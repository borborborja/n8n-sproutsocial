import { setTimeout as sleep } from 'node:timers/promises';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeExecutionData,
	INodeProperties,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import {
	apiOrigin,
	collectRecords,
	completeMedia,
	guidFromFilters,
	record,
	resolvePath,
	retryDelay,
	rows,
	SproutHttpError,
} from './api';
import type { ApiRequest, ApiResponse, Request } from './api';
import { credentialNames, draftLoadOptions, profilesInDraftGroup, validateDraftPhotoLimit } from './draftOptions';
import { readDraftPhotos, readMedia, uploadDraftPhoto, uploadMedia } from './media';
import type { Media } from './media';
import { buildOperationBody, operationDefinitions, operationProperties } from './operations';

const operations = Object.entries(operationDefinitions);
const paginatedOps = operations.filter(([, operation]) => operation.pagination).map(([name]) => name);
const jsonOps = operations.filter(([, operation]) => operation.kind === 'json').map(([name]) => name);
const waitOps = ['completeMultipartUpload', 'uploadMultipart'];

const commonProperties: INodeProperties[] = [
	{
		displayName: 'Authentication',
		name: 'authentication',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'API Token', value: 'apiToken' },
			{ name: 'OAuth2 (Client Credentials)', value: 'oauthClientCredentials' },
			{ name: 'OAuth2 (User Authorization)', value: 'oauthUser' },
		],
		default: 'apiToken',
	},
];

const outputProperties: INodeProperties[] = [
	{
		displayName: 'Binary Property',
		name: 'binaryPropertyName',
		type: 'string',
		default: 'data',
		required: true,
		displayOptions: {
			show: { operation: ['uploadMedia', 'startMultipartUpload', 'uploadMediaPart', 'uploadMultipart'] },
			hide: { mediaSource: ['url'] },
		},
		description: 'Name of the input binary property containing the file or individual part',
	},
	{
		displayName: 'Wait for Media',
		name: 'waitForMedia',
		type: 'boolean',
		default: true,
		displayOptions: { show: { operation: waitOps } },
		description: 'Whether to wait until the media ID is ready to use',
	},
	{
		displayName: 'Maximum Wait (Seconds)',
		name: 'maxWaitSeconds',
		type: 'number',
		default: 120,
		typeOptions: { minValue: 1, maxValue: 900, numberPrecision: 0 },
		displayOptions: { show: { operation: waitOps, waitForMedia: [true] } },
		description: 'If Sprout is still processing after this time, the result includes a submission ID and the earliest time to check again',
	},
	{
		displayName: 'Advanced Request Body',
		name: 'advancedBody',
		type: 'json',
		default: '{}',
		displayOptions: { show: { operation: jsonOps } },
		description: 'JSON object of Sprout API fields. Each top-level key overrides its corresponding field above.',
	},
	{
		displayName: 'Response Format',
		name: 'responseMode',
		type: 'options',
		default: 'items',
		options: [
			{ name: 'One Item Per Result', value: 'items' },
			{ name: 'One Page With Status, Headers and Body', value: 'nativeResponse' },
		],
		description: 'Choose individual results or the complete HTTP response for a single page',
	},
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: true,
		displayOptions: { show: { operation: paginatedOps, responseMode: ['items'] } },
		description: 'Whether to follow pagination and return all available results starting from the selected page or cursor',
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		default: 50,
		typeOptions: { minValue: 1, numberPrecision: 0 },
		displayOptions: { show: { operation: paginatedOps, responseMode: ['items'], returnAll: [false] } },
		description: 'Maximum number of results to return across pages',
	},
];

function parseAdvancedBody(input: unknown): Record<string, unknown> {
	const parsed: unknown = typeof input === 'string' ? JSON.parse(input || '{}') : input;
	if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error('Advanced Request Body must be a JSON object.');
	}
	return parsed as Record<string, unknown>;
}

function createRequest(context: IExecuteFunctions, credential: string): Request {
	return async ({ method, path, body, contentType, retry, returnPending }) => {
		const signal = context.getExecutionCancelSignal();
		const options: IHttpRequestOptions = {
			method,
			url: `${apiOrigin}${path}`,
			headers: { Accept: 'application/json', 'Content-Type': contentType ?? 'application/json' },
			encoding: 'json',
			returnFullResponse: true,
			disableFollowRedirect: true,
			ignoreHttpStatusErrors: credential === credentialNames.apiToken ? true : { ignore: true, except: [401] },
			timeout: 90_000,
			abortSignal: signal,
		};
		if (body !== undefined) options.body = body as IHttpRequestOptions['body'];

		for (let attempt = 0; ; attempt++) {
			signal?.throwIfAborted();
			const response = await context.helpers.httpRequestWithAuthentication.call(context, credential, options) as ApiResponse;
			const notReady = response.statusCode === 202 && retry && !returnPending;
			if (response.statusCode >= 200 && response.statusCode < 300 && !notReady) return response;
			if (retry && attempt < 2 && (notReady || [429, 500, 502, 503, 504].includes(response.statusCode))) {
				const delay = retryDelay(response, attempt);
				if (delay <= 30_000) {
					await sleep(delay, undefined, { signal });
					continue;
				}
			}
			throw new SproutHttpError(response);
		}
	};
}

function asItem(value: unknown): IDataObject {
	if (value !== null && typeof value === 'object' && !Array.isArray(value)) return value as IDataObject;
	return { value } as IDataObject;
}

function responseItems(result: ApiResponse | unknown[], raw: boolean): IDataObject[] {
	if (Array.isArray(result)) return result.map(asItem);
	const { statusCode, headers, body } = result;
	if (raw) return [{ statusCode, headers: headers ?? {}, body: body === '' ? null : body ?? null } as IDataObject];
	const data = rows(body);
	if (data) return data.map(asItem);
	if (body === '' || body === undefined || body === null) return [{ statusCode, success: true }];
	return [asItem(body)];
}

function draftTargets(body: Record<string, unknown>) {
	const group = String(body.group_id ?? '');
	const profiles = Array.isArray(body.customer_profile_ids) ? body.customer_profile_ids.map(String) : [];
	if (!/^\d+$/.test(group) || !profiles.length || profiles.some((id) => !/^\d+$/.test(id))) {
		throw new Error('Choose a calendar group and at least one profile for this draft.');
	}
	return { group, profiles };
}

async function validateDraftSelection(
	request: Request,
	credential: string,
	customerId: unknown,
	body: Record<string, unknown>,
	cache: Map<string, unknown[]>,
): Promise<Array<Record<string, unknown>>> {
	const { group, profiles } = draftTargets(body);
	const path = resolvePath(operationDefinitions.getProfiles.path, () => customerId);
	const key = `${credential}:${path}`;
	let available = cache.get(key);
	if (!available) {
		const profileResponse = await request({ method: 'GET', path, retry: true });
		available = rows(profileResponse.body) ?? [];
		cache.set(key, available);
	}
	const byId = new Map(profilesInDraftGroup(available, group)
		.map((profile) => [String(profile.customer_profile_id ?? profile.id), profile]));
	const selected = profiles.map((id) => byId.get(id)).filter((profile) => profile !== undefined);
	if (selected.length !== profiles.length) {
		throw new Error('Select profiles that belong to the chosen calendar group. Refresh the profile list if the group changed.');
	}
	return selected;
}

async function sendDraft(
	request: Request,
	call: ApiRequest,
	customerId: unknown,
	body: Record<string, unknown>,
	photos: Media[],
	attachments: unknown[],
): Promise<ApiResponse> {
	const payload = { ...body, is_draft: true };
	if (!photos.length) return request({ ...call, body: payload });
	const uploadPath = resolvePath(operationDefinitions.uploadMedia.path, () => customerId);
	const uploaded: Array<{ media_id: string; media_type: 'PHOTO' }> = [];
	for (const photo of photos) {
		try {
			uploaded.push({ media_id: await uploadDraftPhoto(request, uploadPath, photo), media_type: 'PHOTO' });
		} catch (error) {
			const detail = error instanceof Error ? error.message : String(error);
			throw new Error(`Could not upload photo ${uploaded.length + 1} of ${photos.length}. ${detail}`, { cause: error });
		}
	}
	try {
		return await request({ ...call, body: { ...payload, media: [...attachments, ...uploaded] } });
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		const ids = uploaded.map((photo) => photo.media_id).join(', ');
		throw new Error(`Draft creation did not complete after uploading media IDs ${ids}. ${detail}`, { cause: error });
	}
}

export class SproutSocial implements INodeType {
	methods = { loadOptions: draftLoadOptions };

	description: INodeTypeDescription = {
		displayName: 'Sprout Social',
		name: 'sproutSocial',
		icon: 'fa:share-alt',
		group: ['transform'],
		version: [1, 2],
		defaultVersion: 2,
		description: 'Use the Sprout Social public API',
		defaults: { name: 'Sprout Social' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: Object.entries(credentialNames).map(([authentication, name]) => ({
			name,
			required: true,
			displayOptions: { show: { authentication: [authentication] } },
		})),
		properties: [...commonProperties, ...operationProperties, ...outputProperties],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const results: INodeExecutionData[] = [];
		const customers = new Map<string, ApiResponse>();
		const draftProfiles = new Map<string, unknown[]>();
		for (const [index, item] of this.getInputData().entries()) {
			try {
				const read = (name: string, fallback?: unknown) => this.getNodeParameter(name, index, fallback);
				const authentication = String(read('authentication', 'apiToken'));
				const credential = Object.hasOwn(credentialNames, authentication)
					? credentialNames[authentication as keyof typeof credentialNames]
					: undefined;
				if (!credential) throw new Error('Choose a Sprout Social authentication method.');
				const operation = String(read('operation'));
				const definition = Object.hasOwn(operationDefinitions, operation) ? operationDefinitions[operation] : undefined;
				if (!definition) throw new Error(`Unknown Sprout operation ${operation}.`);

				const request = createRequest(this, credential);
				let customerId = definition.path.includes('{customerId}') ? read('customerId', '') : undefined;
				if (definition.path.includes('{customerId}') && !String(customerId ?? '').trim()) {
					let response = customers.get(credential);
					if (!response) {
						response = await request({ method: 'GET', path: operationDefinitions.getCustomers.path, retry: true });
						customers.set(credential, response);
					}
					const available = rows(response.body) ?? [];
					if (available.length !== 1) {
						throw new Error('Specify a Customer ID. Use the Get Customers operation to find the accounts you can access.');
					}
					customerId = record(available[0]).customer_id as string | number | undefined;
				}

				const path = resolvePath(definition.path, (key) => key === 'customerId' ? customerId : read(key));
				if (operation === 'uploadMediaPart') {
					const part = Number(read('partNumber'));
					if (!Number.isSafeInteger(part) || part < 2) throw new Error('Part Number must be a whole number starting at 2.');
				}
				const raw = read('responseMode', 'items') === 'nativeResponse';
				const signal = this.getExecutionCancelSignal();
				const waitSeconds = waitOps.includes(operation) && read('waitForMedia', true)
					? Number(read('maxWaitSeconds', 120))
					: 0;
				if (!Number.isInteger(waitSeconds) || waitSeconds < 0 || waitSeconds > 900) {
					throw new Error('Maximum Wait must be a whole number between 1 and 900 seconds.');
				}
				const call = { method: definition.method, path, retry: definition.readOnly };
				let response: ApiResponse | unknown[];

				if (definition.kind === 'binary' || definition.kind === 'multipart') {
					const property = String(read('binaryPropertyName', 'data'));
					const link = operation !== 'uploadMediaPart' && read('mediaSource', 'binary') === 'url'
						? String(read('mediaUrl', ''))
						: undefined;
					response = await uploadMedia(request, call, readMedia(this, index, property, link), operation, waitSeconds, signal);
				} else if (operation === 'completeMultipartUpload') {
					response = await completeMedia(request, path, waitSeconds, signal);
				} else if (definition.kind === 'json') {
					const payload = { ...buildOperationBody(operation, read), ...parseAdvancedBody(read('advancedBody', '{}')) };
					if (operation === 'createDraft') {
						const photos = readDraftPhotos(this, index, item.binary, read);
						const attachments = payload.media ?? [];
						if (photos.length && !Array.isArray(attachments)) throw new Error('Existing draft media must be a JSON array.');
						const existing = Array.isArray(attachments) ? attachments : [];
						const addingMultiple = photos.length > 1
							|| (photos.length === 1 && existing.some((attachment) => record(attachment).media_type === 'PHOTO'));
						if (read('selectionMode', 'id') === 'list' || addingMultiple) {
							const profiles = await validateDraftSelection(request, credential, customerId, payload, draftProfiles);
							if (photos.length) validateDraftPhotoLimit(profiles, existing, photos.length);
						} else if (photos.length) {
							draftTargets(payload);
						}
						response = await sendDraft(request, call, customerId, payload, photos, existing);
					} else if (definition.pagination) {
						const requested = String(read('postPaginationMode', 'page'));
						let mode: 'page' | 'cursor' | 'guidAsc' | 'guidDesc' = definition.pagination;
						if (definition.supportsGuidCursor) {
							if (requested === 'guidAsc' || requested === 'guidDesc') mode = requested;
							else if (guidFromFilters(payload) && Array.isArray(payload.sort)) {
								if (payload.sort.includes('guid:asc')) mode = 'guidAsc';
								if (payload.sort.includes('guid:desc')) mode = 'guidDesc';
							}
						}
						const limit = read('returnAll', true) ? Infinity : Number(read('limit', 50));
						if (!(limit > 0) || (limit !== Infinity && !Number.isInteger(limit))) throw new Error('Limit must be a positive whole number.');
						response = await collectRecords(request, call, payload, {
							mode,
							startGuid: String(read('startGuid', '')),
							limit,
							singlePage: raw,
							defaultPageSize: operation === 'getListeningMessages' ? 50 : undefined,
						});
					} else {
						response = await request({ ...call, body: payload });
					}
				} else {
					response = await request(call);
				}
				for (const json of responseItems(response, raw)) results.push({ json, pairedItem: { item: index } });
			} catch (error) {
				if (this.getExecutionCancelSignal()?.aborted) throw error;
				const message = error instanceof Error ? error.message : String(error);
				if (!this.continueOnFail()) throw new NodeOperationError(this.getNode(), message, { itemIndex: index });
				results.push({ json: { error: message }, pairedItem: { item: index } });
			}
		}
		return [results];
	}
}
