import type { IBinaryKeyData, IExecuteFunctions } from 'n8n-workflow';
import { completeMedia, mediaChunks, mediaForm, partSize, record, rows, singleUploadLimit } from './api';
import type { ApiRequest, ApiResponse, MediaPart, Request } from './api';

export type Media = { url: string } | { metadata: Omit<MediaPart, 'content'>; stream: () => AsyncIterable<Buffer> };

type ReadParameter = (name: string, fallback?: unknown) => unknown;

export function readMedia(
	context: IExecuteFunctions,
	index: number,
	property: string,
	link?: string,
): Media {
	if (link !== undefined) {
		let url: URL;
		try { url = new URL(link); } catch { throw new Error('Enter a public HTTP or HTTPS media URL.'); }
		if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) {
			throw new Error('Enter a public HTTP or HTTPS media URL without credentials.');
		}
		return { url: url.href };
	}
	const file = context.helpers.assertBinaryData(index, property);
	return {
		metadata: { fileName: file.fileName, mimeType: file.mimeType },
		async *stream() {
			if (file.id) {
				const readable = await context.helpers.getBinaryStream(file.id, partSize);
				for await (const chunk of readable) yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
			} else {
				yield await context.helpers.getBinaryDataBuffer(index, property);
			}
		},
	};
}

export async function uploadMedia(
	request: Request,
	call: ApiRequest,
	media: Media,
	operation: string,
	waitSeconds: number,
	signal?: AbortSignal,
): Promise<ApiResponse> {
	if (operation === 'uploadMultipart') {
		const submissionId = 'url' in media
			? requireSubmissionId(await request({ ...call, ...mediaForm(media.url) }))
			: await uploadParts(request, call, media);
		try {
			return await completeMedia(request, `${call.path}/${encodeURIComponent(submissionId)}`, waitSeconds, signal);
		} catch (error) {
			throw mediaError(error, `Could not complete multipart submission ${submissionId}`);
		}
	}

	if ('url' in media) return request({ ...call, ...mediaForm(media.url) });
	const maxSize = operation === 'uploadMedia' ? singleUploadLimit : partSize;
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of media.stream()) {
		size += chunk.length;
		if (size > maxSize) throw new Error(`The input exceeds ${maxSize / (1024 * 1024)} MiB. Use Upload Multipart for larger files.`);
		chunks.push(chunk);
	}
	if (size === 0) throw new Error('The input file is empty.');
	const form = mediaForm({ ...media.metadata, content: Buffer.concat(chunks, size) });
	return request({ ...call, ...form, retry: operation === 'uploadMediaPart' });
}

function readPhotoUrls(value: unknown): string[] {
	let urls = value;
	if (typeof urls === 'string') {
		const text = urls.trim();
		if (text.startsWith('[')) {
			try { urls = JSON.parse(text) as unknown; } catch { throw new Error('Photo URLs must be valid JSON or one URL per line.'); }
		} else {
			urls = text.split(/\r?\n/);
		}
	}
	if (!Array.isArray(urls) || urls.some((url: unknown) => typeof url !== 'string')) {
		throw new Error('Photo URLs must be a list of URL strings.');
	}
	return (urls as string[]).map((url) => url.trim()).filter(Boolean);
}

export function readDraftPhotos(
	context: IExecuteFunctions,
	index: number,
	binary: IBinaryKeyData | undefined,
	read: ReadParameter,
): Media[] {
	const fromUrl = (url: string) => readMedia(context, index, '', url);
	const fromBinary = (property: string) => {
		const media = readMedia(context, index, property);
		if ('metadata' in media) {
			const mimeType = media.metadata.mimeType?.toLowerCase();
			if (mimeType && mimeType !== 'application/octet-stream' && !mimeType.startsWith('image/')) {
				throw new Error(`Photo Binary Property ${property} must contain an image.`);
			}
		}
		return media;
	};
	switch (read('photoSource', 'none')) {
		case 'none': return [];
		case 'binary': return [fromBinary(String(read('photoBinaryPropertyName', 'data')))];
		case 'url': {
			const urls = readPhotoUrls(read('photoUrl', ''));
			if (!urls.length) throw new Error('Enter at least one URL in Photo URLs.');
			return urls.map(fromUrl);
		}
		case 'allBinary': {
			const prefix = String(read('photoBinaryPrefix', ''));
			const properties = Object.entries(binary ?? {})
				.filter(([name, file]) => name.startsWith(prefix) && file.mimeType?.toLowerCase().startsWith('image/'))
				.map(([name]) => name)
				.sort((first, second) => first.localeCompare(second, undefined, { numeric: true }));
			if (!properties.length) throw new Error('No matching binary images were found. Check the Binary Field Prefix and workflow input.');
			return properties.map(fromBinary);
		}
		case 'multiple': {
			const { items } = record(read('photos', {}));
			if (!Array.isArray(items) || !items.length) throw new Error('Add at least one photo in Photos.');
			return items.map((item: unknown) => {
				const photo = record(item);
				if (photo.source === 'url') return fromUrl(String(photo.url ?? ''));
				if (photo.source === undefined || photo.source === 'binary') {
					return fromBinary(String(photo.binaryPropertyName ?? 'data'));
				}
				throw new Error('Choose a valid source for each photo.');
			});
		}
		default: throw new Error('Choose a valid Photo Source. For links, select Public URLs and enter them in Photo URLs.');
	}
}

export async function uploadDraftPhoto(request: Request, path: string, media: Media): Promise<string> {
	const response = await uploadMedia(request, { method: 'POST', path }, media, 'uploadMedia', 0);
	const mediaId = record(rows(response.body)?.[0]).media_id ?? record(response.body).media_id;
	if (typeof mediaId !== 'string' || !mediaId.trim()) {
		throw new Error('Sprout did not return a media ID for the uploaded photo. The draft was not created.');
	}
	return mediaId;
}

async function uploadParts(request: Request, call: ApiRequest, media: Exclude<Media, { url: string }>): Promise<string> {
	let submissionId: string | undefined;
	let part = 1;
	for await (const content of mediaChunks(media.stream())) {
		const form = mediaForm({ ...media.metadata, content });
		if (submissionId === undefined) {
			submissionId = requireSubmissionId(await request({ ...call, ...form }));
		} else {
			const path = `${call.path}/${encodeURIComponent(submissionId)}/part/${part}`;
			try {
				await request({ ...call, path, ...form, retry: true });
			} catch (error) {
				throw mediaError(error, `Multipart submission ${submissionId} failed on part ${part}`);
			}
		}
		part++;
	}
	if (submissionId === undefined) throw new Error('The input file is empty.');
	return submissionId;
}

function requireSubmissionId(response: ApiResponse): string {
	const id = record(rows(response.body)?.[0]).submission_id ?? record(response.body).submission_id;
	if (typeof id !== 'string' || !id || id === '.' || id === '..') {
		throw new Error('Sprout did not return a valid multipart submission ID.');
	}
	return id;
}

function mediaError(error: unknown, detail: string): Error {
	return new Error(`${detail}. ${error instanceof Error ? error.message : String(error)}`, { cause: error });
}
