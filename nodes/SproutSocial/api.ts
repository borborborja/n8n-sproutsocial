import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { sproutApiBaseUrl } from '../../credentials/SproutSocial.constants';

export const apiOrigin = sproutApiBaseUrl;
export const partSize = 5 * 1024 * 1024;
export const singleUploadLimit = 50 * 1024 * 1024;

export interface ApiResponse {
	statusCode: number;
	headers?: Record<string, unknown>;
	body: unknown;
}

export interface ApiRequest {
	method: 'GET' | 'POST';
	path: string;
	body?: Record<string, unknown> | Buffer;
	contentType?: string;
	retry?: boolean;
	returnPending?: boolean;
}

export type Request = (request: ApiRequest) => Promise<ApiResponse>;

export function record(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

export function rows(body: unknown): unknown[] | undefined {
	if (Array.isArray(body)) return body;
	const data = record(body).data;
	return Array.isArray(data) ? data : undefined;
}

export function resolvePath(path: string, value: (key: string) => unknown): string {
	return path.replace(/\{(\w+)\}/g, (_match, key: string) => {
		const parameter = value(key);
		const segment = typeof parameter === 'number' || typeof parameter === 'string'
			? String(parameter).trim()
			: '';
		if (!segment || segment === '.' || segment === '..') {
			throw new Error(`Provide a valid ${key} for this operation.`);
		}
		return encodeURIComponent(segment);
	});
}

export function header(headers: ApiResponse['headers'], name: string): string | undefined {
	const entry = Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === name);
	return entry?.[1] == null ? undefined : String(entry[1]);
}

export class SproutHttpError extends Error {
	constructor(public readonly response: ApiResponse) {
		const details = record(response.body);
		const explanation = details.error ?? details.message;
		const requestId = header(response.headers, 'x-sprout-request-id');
		const hints: Record<number, string> = {
			401: 'Check the Sprout credentials and reconnect if the token expired.',
			403: 'Check API access, permissions, the customer ID, and the profiles or features in this request.',
			429: 'Wait and retry, or check whether the account reached the monthly request limit.',
		};
		super([
			`Sprout returned HTTP ${response.statusCode}.`,
			typeof explanation === 'string' ? explanation : undefined,
			hints[response.statusCode],
			requestId ? `Sprout request ID ${requestId}.` : undefined,
		].filter(Boolean).join(' '));
	}
}

export function retryDelay(response: ApiResponse, attempt: number): number {
	const value = header(response.headers, 'retry-after');
	if (value !== undefined) {
		const seconds = Number(value);
		if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
		const until = Date.parse(value);
		if (!Number.isNaN(until)) return Math.max(0, until - Date.now());
	}
	return 1000 * 2 ** attempt;
}

type PaginationMode = 'page' | 'cursor' | 'guidAsc' | 'guidDesc';

interface Pagination {
	mode: PaginationMode;
	startGuid?: string;
	limit: number;
	singlePage?: boolean;
	defaultPageSize?: number;
}

const guidRange = /^guid\.(?:gt|lt)\(([^()]*)\)$/i;

export function guidFromFilters(payload: Record<string, unknown>): string | undefined {
	const filters = Array.isArray(payload.filters) ? payload.filters : [];
	return filters.map((filter) => typeof filter === 'string' ? guidRange.exec(filter.trim())?.[1] : undefined)
		.find((guid) => guid !== undefined);
}

function guidPayload(payload: Record<string, unknown>, mode: PaginationMode, guid?: string) {
	const { page: _page, ...rest } = payload;
	const filters = Array.isArray(payload.filters)
		? payload.filters.filter((filter) => typeof filter !== 'string' || !guidRange.test(filter.trim()))
		: [];
	const fields = Array.isArray(payload.fields) ? payload.fields : [];
	const asc = mode === 'guidAsc';
	if (guid && /[()\r\n]/.test(guid)) throw new Error('Provide a valid post GUID.');
	return {
		...rest,
		fields: fields.includes('guid') ? fields : ['guid', ...fields],
		filters: guid ? [`guid.${asc ? 'gt' : 'lt'}(${guid})`, ...filters] : filters,
		sort: [asc ? 'guid:asc' : 'guid:desc'],
	};
}

export async function collectRecords(
	request: Request,
	call: ApiRequest,
	payload: Record<string, unknown>,
	options: Pagination,
): Promise<ApiResponse | unknown[]> {
	const { mode, limit, singlePage, defaultPageSize } = options;
	const usesGuid = mode === 'guidAsc' || mode === 'guidDesc';
	const seen = new Set<string>();
	let cursor: unknown = payload.page_cursor;
	let guid = options.startGuid || guidFromFilters(payload);
	let page = Number(payload.page ?? 1);
	if (mode === 'page' && (!Number.isInteger(page) || page < 1)) {
		throw new Error('Page must be a positive whole number.');
	}
	const collected: unknown[] = [];

	while (true) {
		const body: Record<string, unknown> = usesGuid ? guidPayload(payload, mode, guid) : { ...payload };
		if (mode === 'page') body.page = page;
		if (mode === 'cursor' && cursor !== undefined) body.page_cursor = cursor;
		const response = await request({ ...call, body });
		if (singlePage) return response;
		const data = rows(response.body);
		if (!data) throw new Error('Sprout returned no data array for a paginated operation.');
		collected.push(...data.slice(0, limit - collected.length));
		if (collected.length >= limit) return collected;

		const paging = record(record(response.body).paging);
		if (usesGuid) {
			if (data.length === 0) return collected;
			const last = record(data.at(-1)).guid;
			if ((typeof last !== 'string' && typeof last !== 'number') || String(last) === '') {
				throw new Error('Sprout did not return a post GUID for the next page.');
			}
			const next = String(last);
			if (next === guid || seen.has(next)) throw new Error('Sprout repeated a post GUID. Pagination halted.');
			seen.add(next);
			guid = next;
		} else if (mode === 'cursor') {
			const next = paging.next_cursor;
			if (typeof next !== 'string' || !next) return collected;
			if (next === cursor || seen.has(next)) throw new Error('Sprout repeated a page cursor. Pagination halted.');
			seen.add(next);
			cursor = next;
		} else {
			const lastPage = Number(paging.total_pages);
			if (Number.isFinite(lastPage)) {
				if (page >= lastPage) return collected;
			} else {
				const pageSize = Number(payload.limit ?? defaultPageSize);
				if (paging.current_page === undefined || !pageSize || data.length < pageSize) return collected;
			}
			if (paging.current_page !== undefined && Number(paging.current_page) !== page) {
				throw new Error('Sprout returned a different page than requested. Pagination halted.');
			}
			page++;
		}
	}
}

export interface MediaPart {
	content: Buffer;
	fileName?: string;
	mimeType?: string;
}

export function mediaForm(part: MediaPart | string): Pick<ApiRequest, 'body' | 'contentType'> {
	const boundary = `n8n-sprout-${randomUUID()}`;
	const closing = Buffer.from(`\r\n--${boundary}--\r\n`);
	const contentType = `multipart/form-data; boundary=${boundary}`;
	if (typeof part === 'string') {
		return {
			body: Buffer.concat([
				Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="media_url"\r\n\r\n${part}`),
				closing,
			]),
			contentType,
		};
	}
	const fileName = (part.fileName || 'upload').replace(/["\\\r\n]/g, '_');
	const mimeType = part.mimeType && /^[\w.+-]+\/[\w.+-]+$/.test(part.mimeType)
		? part.mimeType
		: 'application/octet-stream';
	const opening = Buffer.from(
		`--${boundary}\r\nContent-Disposition: form-data; name="media"; filename="${fileName}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
	);
	return { body: Buffer.concat([opening, part.content, closing]), contentType };
}

export async function* mediaChunks(source: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
	let part = Buffer.allocUnsafe(partSize);
	let offset = 0;
	for await (const chunk of source) {
		for (let consumed = 0; consumed < chunk.length;) {
			const bytes = Math.min(partSize - offset, chunk.length - consumed);
			chunk.copy(part, offset, consumed, consumed + bytes);
			offset += bytes;
			consumed += bytes;
			if (offset === partSize) {
				yield part;
				part = Buffer.allocUnsafe(partSize);
				offset = 0;
			}
		}
	}
	if (offset > 0) yield part.subarray(0, offset);
}

export async function completeMedia(
	request: Request,
	path: string,
	waitSeconds: number,
	signal?: AbortSignal,
): Promise<ApiResponse> {
	const deadline = Date.now() + waitSeconds * 1000;
	while (true) {
		const response = await request({ method: 'GET', path, retry: true, returnPending: true });
		if (response.statusCode !== 202 || waitSeconds === 0) return response;
		const waitUntil = record(rows(response.body)?.[0]).wait_until;
		const earliest = typeof waitUntil === 'string' ? Date.parse(waitUntil) : NaN;
		const delay = Math.max(1000, Number.isNaN(earliest) ? 0 : earliest - Date.now());
		if (Date.now() + delay > deadline) return response;
		await sleep(delay, undefined, { signal });
	}
}
