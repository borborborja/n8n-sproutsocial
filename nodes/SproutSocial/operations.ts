import type { INodeProperties, INodePropertyOptions } from 'n8n-workflow';

export interface OperationDefinition {
	method: 'GET' | 'POST';
	path: string;
	kind?: 'json' | 'binary' | 'multipart';
	pagination?: 'page' | 'cursor';
	supportsGuidCursor?: boolean;
	readOnly?: boolean;
	bodyParameters?: readonly string[];
}

type ParameterReader = (name: string, fallback?: unknown) => unknown;

const customerPath = '/v1/{customerId}';
const metadataPath = `${customerPath}/metadata/customer`;
const publishingPath = `${customerPath}/publishing/posts`;
const submissionsPath = `${customerPath}/media/submission`;
const topicPath = `${customerPath}/listening/topics/{topicId}`;

const paged = ['page', 'limit'];
const cursored = ['page_cursor', 'limit'];

export const operationDefinitions: Record<string, OperationDefinition> = {
	getCustomers: { method: 'GET', path: '/v1/metadata/client', readOnly: true },
	getProfiles: { method: 'GET', path: metadataPath, readOnly: true },
	getProfilesV2: { method: 'GET', path: '/v2/{customerId}/metadata/customer', readOnly: true },
	getTags: { method: 'GET', path: `${metadataPath}/tags`, readOnly: true },
	getGroups: { method: 'GET', path: `${metadataPath}/groups`, readOnly: true },
	getUsers: { method: 'GET', path: `${metadataPath}/users`, readOnly: true },
	getTopics: { method: 'GET', path: `${metadataPath}/topics`, readOnly: true },
	getTeams: { method: 'GET', path: `${metadataPath}/teams`, readOnly: true },
	getCaseQueues: { method: 'GET', path: `${metadataPath}/queues`, readOnly: true },
	getProfileAnalytics: {
		method: 'POST',
		path: `${customerPath}/analytics/profiles`,
		kind: 'json',
		pagination: 'page',
		readOnly: true,
		bodyParameters: ['filters', 'metrics', ...paged],
	},
	getPostAnalytics: {
		method: 'POST',
		path: `${customerPath}/analytics/posts`,
		kind: 'json',
		pagination: 'page',
		supportsGuidCursor: true,
		readOnly: true,
		bodyParameters: ['filters', 'fields', 'metrics', 'sort', 'timezone', ...paged],
	},
	getListeningMessages: {
		method: 'POST',
		path: `${topicPath}/messages`,
		kind: 'json',
		pagination: 'page',
		readOnly: true,
		bodyParameters: ['filters', 'fields', 'metrics', 'sort', 'timezone', 'scale_metrics_with_reposts', ...paged],
	},
	getListeningMetrics: {
		method: 'POST',
		path: `${topicPath}/metrics`,
		kind: 'json',
		readOnly: true,
		bodyParameters: ['filters', 'metrics', 'dimensions', 'sort', 'timezone', 'limit', 'scale_metrics_with_reposts'],
	},
	getInboxMessages: {
		method: 'POST',
		path: `${customerPath}/messages`,
		kind: 'json',
		pagination: 'cursor',
		readOnly: true,
		bodyParameters: ['filters', 'fields', 'sort', 'timezone', ...cursored],
	},
	createDraft: {
		method: 'POST',
		path: publishingPath,
		kind: 'json',
		bodyParameters: ['group_id', 'customer_profile_ids', 'text', 'tag_ids', 'media', 'delivery', 'is_draft'],
	},
	getPublishingPost: {
		method: 'GET',
		path: `${publishingPath}/{publishingPostId}`,
		readOnly: true,
	},
	uploadMedia: {
		method: 'POST',
		path: `${customerPath}/media/`,
		kind: 'binary',
	},
	startMultipartUpload: {
		method: 'POST',
		path: submissionsPath,
		kind: 'binary',
	},
	uploadMediaPart: {
		method: 'POST',
		path: `${submissionsPath}/{submissionId}/part/{partNumber}`,
		kind: 'binary',
	},
	completeMultipartUpload: {
		method: 'GET',
		path: `${submissionsPath}/{submissionId}`,
		readOnly: true,
	},
	uploadMultipart: {
		method: 'POST',
		path: submissionsPath,
		kind: 'multipart',
	},
	getCases: {
		method: 'POST',
		path: `${customerPath}/cases/filter`,
		kind: 'json',
		pagination: 'cursor',
		readOnly: true,
		bodyParameters: ['filters', 'sort', 'timezone', ...cursored],
	},
};

const metadata = [
	['Get Case Queues', 'getCaseQueues', 'List case queues'],
	['Get Customers', 'getCustomers', 'List the customers available to this credential'],
	['Get Groups', 'getGroups', 'List the groups of a customer'],
	['Get Profiles', 'getProfiles', 'List the connected profiles of a customer (API v1)'],
	['Get Profiles (API v2)', 'getProfilesV2', 'List connected profiles using the v2 route mentioned in Sprout’s API changelog'],
	['Get Tags', 'getTags', 'List active and archived tags'],
	['Get Teams', 'getTeams', 'List the teams of a customer'],
	['Get Topics', 'getTopics', 'List the listening topics of a customer'],
	['Get Users', 'getUsers', 'List the users of a customer'],
] as const;
const analytics = [
	['Get Post Analytics', 'getPostAnalytics', 'Get metrics and fields for posts'],
	['Get Profile Analytics', 'getProfileAnalytics', 'Get metrics for owned profiles'],
] as const;
const listening = [
	['Get Topic Messages', 'getListeningMessages', 'Get messages for a listening topic'],
	['Get Topic Metrics', 'getListeningMetrics', 'Get aggregated metrics for a listening topic'],
] as const;
const inbox = [
	['Get Inbox Messages', 'getInboxMessages', 'Get inbox messages by group, profile, period, or message ID'],
] as const;
const publishing = [
	['Create Draft', 'createDraft', 'Create a publication draft in the Sprout calendar'],
	['Get Publishing Post', 'getPublishingPost', 'Get a publishing post by ID'],
] as const;
const media = [
	['Complete Multipart Upload', 'completeMultipartUpload', 'Get the final media ID for a multipart submission'],
	['Start Multipart Upload', 'startMultipartUpload', 'Submit the first part of a file or start a URL download'],
	['Upload Media', 'uploadMedia', 'Upload a file or download a URL in one request'],
	['Upload Media Part', 'uploadMediaPart', 'Submit the next part of a multipart upload'],
	['Upload Multipart', 'uploadMultipart', 'Upload a whole file or download a URL using the multipart API'],
] as const;
const cases = [
	['Get Cases', 'getCases', 'Get cases by ID or by a date range of up to one week'],
] as const;

type OperationChoice = readonly [displayName: string, value: string, description: string];

function operationMenu(
	resource: string,
	choices: readonly OperationChoice[],
	defaultValue: string,
): INodeProperties {
	const options: INodePropertyOptions[] = choices.map(([name, value, description]) => ({
		name,
		value,
		description,
		action: description,
	}));
	return {
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		default: defaultValue,
		displayOptions: { show: { resource: [resource] } },
		options,
	};
}

function textParameter(
	displayName: string,
	name: string,
	operations: string[],
	options: Partial<INodeProperties>,
): INodeProperties {
	return {
		displayName,
		name,
		type: 'string',
		default: '',
		displayOptions: { show: { operation: operations } },
		...options,
	};
}

const draftV1 = { operation: ['createDraft'], '@version': [1] };
const draftV2 = { operation: ['createDraft'], '@version': [2] };
const draftFromList = { ...draftV2, selectionMode: ['list'] };
const draftWithCalendar = { ...draftFromList, groupId: [{ _cnd: { exists: true as const } }] };
const draftById = { ...draftV2, selectionMode: ['id'] };

function draftIdFields(displayName: string, name: string, options: Partial<INodeProperties>): INodeProperties[] {
	return [draftV1, draftById].map((show) =>
		textParameter(displayName, name, ['createDraft'], { ...options, displayOptions: { show } }),
	);
}

function operationsWith(field: string): string[] {
	return Object.keys(operationDefinitions).filter((operation) =>
		operationDefinitions[operation].bodyParameters?.includes(field),
	);
}

const datedFilters = {
	getProfileAnalytics: ['customer_profile_id.eq(1234, 5678)', 'reporting_period.in(2026-01-01...2026-02-01)'],
	getPostAnalytics: ['customer_profile_id.eq(1234, 5678)', 'created_time.in(2026-01-01...2026-02-01)'],
	getListeningMessages: ['created_time.in(2026-01-01...2026-02-01)', 'network.eq(INSTAGRAM,BLUESKY)'],
	getListeningMetrics: ['created_time.in(2026-01-01...2026-02-01)', 'network.eq(INSTAGRAM,BLUESKY)'],
	getInboxMessages: ['group_id.eq(78910)', 'customer_profile_id.eq(1234, 5678)', 'created_time.in(2026-01-01...2026-02-01)'],
	getCases: ['updated_time.in(2026-01-01...2026-01-08)', 'priority.eq(HIGH,LOW)'],
};
const mediaWithUrl = ['uploadMedia', 'startMultipartUpload', 'uploadMultipart'];
const boundedPageSizes = ['getInboxMessages', 'getListeningMessages', 'getCases'];
const guidModes = ['guidAsc', 'guidDesc'];
const listFields = [
	{
		field: 'fields',
		displayName: 'Fields',
		placeholder: 'guid, created_time, text',
		description: 'Fields to return. Separate values with commas or line breaks, or provide a JSON array. Listening topic messages require at least one field.',
	},
	{
		field: 'metrics',
		displayName: 'Metrics',
		placeholder: 'impressions, likes',
		description: 'Metrics to return, using their exact API names. Available metrics depend on the operation and social network. Separate values with commas or line breaks, or provide a JSON array.',
	},
	{
		field: 'sort',
		displayName: 'Sort',
		placeholder: 'created_time:desc',
		description: 'Fields and directions in API format. Separate values with commas or line breaks, or provide a JSON array. Post GUID pagination sets the sort automatically.',
	},
	{
		field: 'dimensions',
		displayName: 'Dimensions',
		placeholder: 'created_time.by(day), sentiment',
		description: 'Break down topic metrics by dimensions such as time, network, or sentiment. Separate values with commas or line breaks, or provide a JSON array.',
	},
];

export const operationProperties: INodeProperties[] = [
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Analytics', value: 'analytics' },
			{ name: 'Case', value: 'case' },
			{ name: 'Listening', value: 'listening' },
			{ name: 'Media', value: 'media' },
			{ name: 'Message', value: 'message' },
			{ name: 'Metadata', value: 'metadata' },
			{ name: 'Publishing', value: 'publishing' },
		],
		default: 'metadata',
	},
	operationMenu('analytics', analytics, 'getPostAnalytics'),
	operationMenu('case', cases, 'getCases'),
	operationMenu('listening', listening, 'getListeningMessages'),
	operationMenu('media', media, 'uploadMedia'),
	operationMenu('message', inbox, 'getInboxMessages'),
	operationMenu('metadata', metadata, 'getCustomers'),
	operationMenu('publishing', publishing, 'createDraft'),
	{
		displayName: 'Select Targets',
		name: 'selectionMode',
		type: 'options',
		noDataExpression: true,
		default: 'list',
		options: [
			{ name: 'From Lists', value: 'list' },
			{ name: 'By ID', value: 'id' },
		],
		displayOptions: { show: draftV2 },
	},
	textParameter('Customer ID', 'customerId', Object.keys(operationDefinitions).filter((name) => name !== 'getCustomers' && name !== 'createDraft'), {
		placeholder: '123456',
		description: 'Numeric customer ID returned by Get Customers. Leave blank to use the only customer available to the credential.',
	}),
	...draftIdFields('Customer ID', 'customerId', {
		placeholder: '123456',
		description: 'Numeric customer ID returned by Get Customers. Leave blank to use the only customer available to the credential.',
	}),
	{
		displayName: 'Account',
		name: 'customerId',
		type: 'options',
		default: '',
		typeOptions: { loadOptionsMethod: 'getDraftCustomers', loadOptionsDependsOn: ['authentication'] },
		displayOptions: { show: draftFromList },
		description: 'Sprout account. Leave blank if the credential has access to a single account.',
	},
	textParameter('Topic ID', 'topicId', ['getListeningMessages', 'getListeningMetrics'], {
		required: true,
		description: 'ID returned by Get Topics',
	}),
	textParameter('Publishing Post ID', 'publishingPostId', ['getPublishingPost'], {
		required: true,
		description: 'The publishing_post_id returned by Create Draft',
	}),
	textParameter('Submission ID', 'submissionId', ['uploadMediaPart', 'completeMultipartUpload'], {
		required: true,
		description: 'The submission_id returned by Start Multipart Upload',
	}),
	{
		displayName: 'Part Number',
		name: 'partNumber',
		type: 'number',
		default: 2,
		required: true,
		typeOptions: { minValue: 2, numberPrecision: 0 },
		displayOptions: { show: { operation: ['uploadMediaPart'] } },
		description: 'Sequential part index. The starting request already supplied part 1.',
	},
	{
		displayName: 'Media Source',
		name: 'mediaSource',
		type: 'options',
		default: 'binary',
		options: [
			{ name: 'Binary Input', value: 'binary' },
			{ name: 'Public URL', value: 'url' },
		],
		displayOptions: { show: { operation: mediaWithUrl } },
		description: 'Send a binary file from the input item or ask Sprout to download a public URL',
	},
	textParameter('Media URL', 'mediaUrl', mediaWithUrl, {
		required: true,
		placeholder: 'https://example.com/image.jpg',
		displayOptions: { show: { operation: mediaWithUrl, mediaSource: ['url'] } },
		description: 'Public HTTP or HTTPS address from which Sprout can download the media',
	}),
	...Object.entries(datedFilters).map(([operation, examples]) =>
		textParameter('Filters', 'filters', [operation], {
			placeholder: examples.join('\n'),
			typeOptions: { rows: 4 },
			description: 'Write one Sprout filter expression per line or supply a JSON array. Keep all values for a filter together inside its parentheses.',
		}),
	),
	...listFields.map(({ displayName, field, placeholder, description }) =>
		textParameter(displayName, field, operationsWith(field), {
			placeholder,
			typeOptions: { rows: 2 },
			description,
		}),
	),
	textParameter('Time Zone', 'timezone', operationsWith('timezone'), {
		placeholder: 'Europe/Madrid',
		description: 'IANA time zone name used for date and time filters',
	}),
	{
		displayName: 'Include Bluesky Reposts',
		name: 'scaleMetricsWithReposts',
		type: 'boolean',
		default: false,
		displayOptions: { show: { operation: operationsWith('scale_metrics_with_reposts') } },
		description: 'Whether reposts count towards Bluesky volume',
	},
	{
		displayName: 'Pagination Method',
		name: 'postPaginationMode',
		type: 'options',
		default: 'page',
		options: [
			{ name: 'Page Number', value: 'page', description: 'Use page numbers for up to 10,000 matching results' },
			{ name: 'Post GUID (Ascending)', value: 'guidAsc', description: 'Start after a GUID and move towards larger GUIDs' },
			{ name: 'Post GUID (Descending)', value: 'guidDesc', description: 'Start before a GUID and move towards smaller GUIDs' },
		],
		displayOptions: { show: { operation: ['getPostAnalytics'] } },
		description: 'How to load post analytics. GUID mode needs a query that the Sprout API supports with GUID range filters.',
	},
	textParameter('Starting GUID', 'startGuid', ['getPostAnalytics'], {
		displayOptions: { show: { operation: ['getPostAnalytics'], postPaginationMode: guidModes } },
		description: 'Resume after this GUID in ascending mode or before it in descending mode. Leave blank to start from the first result.',
	}),
	{
		displayName: 'Starting Page',
		name: 'page',
		type: 'number',
		default: 1,
		typeOptions: { minValue: 1, numberPrecision: 0 },
		displayOptions: { show: { operation: ['getProfileAnalytics', 'getListeningMessages'] } },
		description: 'First results page to request, starting at 1',
	},
	{
		displayName: 'Starting Page',
		name: 'page',
		type: 'number',
		default: 1,
		typeOptions: { minValue: 1, numberPrecision: 0 },
		displayOptions: { show: { operation: ['getPostAnalytics'], postPaginationMode: ['page'] } },
		description: 'First results page to request, starting at 1',
	},
	textParameter('Starting Cursor', 'pageCursor', operationsWith('page_cursor'), {
		description: 'The next_cursor returned by an earlier request. Leave blank to start from the first page.',
	}),
	{
		displayName: 'Page Size',
		name: 'pageSize',
		type: 'number',
		default: 0,
		typeOptions: { minValue: 0, numberPrecision: 0 },
		displayOptions: { show: { operation: ['getProfileAnalytics', 'getPostAnalytics'] } },
		description: 'Maximum results per API request. Use 0 to keep the default of 1,000 for profiles or 50 for posts.',
	},
	{
		displayName: 'Page Size',
		name: 'pageSize',
		type: 'number',
		default: 0,
		typeOptions: { minValue: 0, maxValue: 100, numberPrecision: 0 },
		displayOptions: { show: { operation: boundedPageSizes } },
		description: 'Maximum results per API request, up to 100. Use 0 for the API default of 50.',
	},
	{
		displayName: 'Result Limit',
		name: 'pageSize',
		type: 'number',
		default: 0,
		typeOptions: { minValue: 0, numberPrecision: 0 },
		displayOptions: { show: { operation: ['getListeningMetrics'] } },
		description: 'Maximum rows in the metrics response. Use 0 for the API default of 50.',
	},
	...draftIdFields('Group ID', 'groupId', {
		placeholder: '12345',
		description: 'ID of the Sprout group containing all of the draft’s target profiles',
	}),
	{
		displayName: 'Calendar / Group',
		name: 'groupId',
		type: 'options',
		default: '',
		required: true,
		typeOptions: { loadOptionsMethod: 'getDraftGroups', loadOptionsDependsOn: ['authentication', 'customerId'] },
		displayOptions: { show: draftFromList },
		description: 'Group whose Sprout Publishing Calendar will receive the draft',
	},
	{
		displayName: 'Network',
		name: 'draftNetwork',
		type: 'options',
		default: 'all',
		typeOptions: { loadOptionsMethod: 'getDraftNetworks', loadOptionsDependsOn: ['authentication', 'customerId', 'groupId'] },
		displayOptions: { show: draftWithCalendar },
		description: 'Filter the connected profiles shown below by social network',
	},
	...draftIdFields('Customer Profile IDs', 'profileIds', {
		placeholder: '1234, 5678',
		description: 'Target profile IDs from the same group. Separate IDs with commas or line breaks, or provide a JSON array.',
	}),
	{
		displayName: 'Profiles',
		name: 'profileIds',
		type: 'multiOptions',
		default: [],
		required: true,
		typeOptions: { loadOptionsMethod: 'getDraftProfiles', loadOptionsDependsOn: ['authentication', 'customerId', 'groupId', 'draftNetwork'] },
		displayOptions: { show: draftWithCalendar },
		description: 'One or more connected profiles in the selected calendar group',
	},
	textParameter('Text', 'draftText', ['createDraft'], {
		typeOptions: { rows: 4 },
		description: 'The text of the draft. Whether text is required depends on the social network and the media included.',
	}),
	...draftIdFields('Tag IDs', 'tagIds', {
		placeholder: '123, 456',
		description: 'Optional tag IDs separated with commas or line breaks, or supplied as a JSON array',
	}),
	{
		displayName: 'Tags',
		name: 'tagIds',
		type: 'multiOptions',
		default: [],
		typeOptions: { loadOptionsMethod: 'getDraftTags', loadOptionsDependsOn: ['authentication', 'customerId', 'groupId'] },
		displayOptions: { show: draftWithCalendar },
		description: 'Optional Sprout labels for the draft, available to the selected calendar group',
	},
	textParameter('Scheduled Times', 'scheduledTimes', ['createDraft'], {
		placeholder: '2027-01-01T10:00:00Z',
		displayOptions: { show: draftV1 },
		description: 'Optional future UTC timestamps separated by commas or line breaks, or supplied as a JSON array. The post remains a draft.',
	}),
	{
		displayName: 'Scheduled Times',
		name: 'scheduledDates',
		type: 'fixedCollection',
		default: {},
		placeholder: 'Add Scheduled Time',
		typeOptions: { multipleValues: true },
		displayOptions: { show: draftV2 },
		description: 'Optional future times in the Sprout calendar. The post remains a draft.',
		options: [{
			name: 'times',
			displayName: 'Scheduled Time',
			values: [{
				displayName: 'Date and Time',
				name: 'dateTime',
				type: 'dateTime',
				default: '',
				required: true,
			}],
		}],
	},
	{
		displayName: 'Photo Source',
		name: 'photoSource',
		type: 'options',
		default: 'none',
		options: [
			{ name: 'None', value: 'none' },
			{ name: 'Binary Input', value: 'binary' },
			{ name: 'Public URLs', value: 'url' },
			{ name: 'Multiple Photos', value: 'multiple' },
			{ name: 'All Image Inputs', value: 'allBinary' },
		],
		displayOptions: { show: { operation: ['createDraft'] } },
		description: 'Select where the photos come from. Enter URLs in the Photo URLs field.',
	},
	textParameter('Photo Binary Property', 'photoBinaryPropertyName', ['createDraft'], {
		default: 'data',
		required: true,
		typeOptions: { binaryDataProperty: true },
		displayOptions: { show: { operation: ['createDraft'], photoSource: ['binary'] } },
		description: 'Name of the binary input field containing the photo',
	}),
	textParameter('Photo URLs', 'photoUrl', ['createDraft'], {
		required: true,
		placeholder: 'https://example.com/image.jpg',
		typeOptions: { rows: 4 },
		displayOptions: { show: { operation: ['createDraft'], photoSource: ['url'] } },
		description: 'Enter one public HTTP or HTTPS URL per line, or use an expression that returns a list of URLs. Photos are attached in the listed order.',
	}),
	{
		displayName: 'Photos',
		name: 'photos',
		type: 'fixedCollection',
		default: {},
		placeholder: 'Add Photo',
		typeOptions: { multipleValues: true, sortable: true },
		displayOptions: { show: { operation: ['createDraft'], photoSource: ['multiple'] } },
		description: 'Add binary images or public URLs in the desired order. Each selected network sets its own attachment limit.',
		options: [{
			name: 'items',
			displayName: 'Photo',
			values: [
				{
					displayName: 'Source',
					name: 'source',
					type: 'options',
					default: 'binary',
					options: [
						{ name: 'Binary Input', value: 'binary' },
						{ name: 'Public URL', value: 'url' },
					],
				},
				{
					displayName: 'Binary Property',
					name: 'binaryPropertyName',
					type: 'string',
					default: 'data',
					required: true,
					typeOptions: { binaryDataProperty: true },
					displayOptions: { show: { source: ['binary'] } },
					description: 'Name of the binary input field containing the photo',
				},
				{
					displayName: 'Public URL',
					name: 'url',
					type: 'string',
					default: '',
					required: true,
					placeholder: 'https://example.com/image.jpg',
					displayOptions: { show: { source: ['url'] } },
					description: 'Public HTTP or HTTPS address from which Sprout can download the photo',
				},
			],
		}],
	},
	textParameter('Binary Field Prefix', 'photoBinaryPrefix', ['createDraft'], {
		placeholder: 'photo',
		displayOptions: { show: { operation: ['createDraft'], photoSource: ['allBinary'] } },
		description: 'Leave blank to include all image fields. Use photo for a form field named photo, including numbered files such as photo_0.',
	}),
	{
		displayName: 'Add alt text to X photos in Sprout Compose after the draft is created.',
		name: 'xPhotoAltNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: { ...draftWithCalendar, draftNetwork: ['twitter'], photoSource: ['binary', 'url', 'multiple', 'allBinary'] } },
	},
	textParameter('Media JSON', 'draftMedia', ['createDraft'], {
		type: 'json',
		placeholder: '[{"media_id":"…","media_type":"PHOTO"}]',
		description: 'Ordered array of media objects with media_id and media_type. Optional Facebook video tracking goes under facebook.tracking.',
	}),
];

function parseList(value: unknown, name: string, splitOn: RegExp): string[] {
	if (value === '' || value === undefined || value === null) return [];
	const items: unknown = typeof value === 'string'
		? value.trimStart().startsWith('[')
			? parseJson(value, name)
			: value.split(splitOn)
		: value;
	if (!Array.isArray(items) || items.some((item: unknown) => typeof item !== 'string')) {
		throw new Error(`${name} must be a list of strings.`);
	}
	return items.map((item: string) => item.trim()).filter(Boolean);
}

function parseJson(value: string, name: string): unknown {
	try {
		return JSON.parse(value) as unknown;
	} catch {
		throw new Error(`${name} is not valid JSON.`);
	}
}

function positiveInteger(value: unknown, name: string): number {
	const integer = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
	if (typeof integer !== 'number' || !Number.isSafeInteger(integer) || integer <= 0) {
		throw new Error(`${name} must be a positive integer.`);
	}
	return integer;
}

function publishingIds(value: unknown, name: string): number[] {
	if (value === '' || value === undefined || value === null) return [];
	if (typeof value === 'number') return [positiveInteger(value, name)];
	const items: unknown = typeof value === 'string' && value.trimStart().startsWith('[')
		? parseJson(value, name)
		: typeof value === 'string'
			? value.split(/[,\n]+/).filter((item) => item.trim())
			: value;
	if (!Array.isArray(items)) throw new Error(`${name} must be a list of IDs.`);
	return items.map((item: unknown) => positiveInteger(item, name));
}

function draftScheduledTimes(read: ParameterReader): string[] {
	const selected = read('scheduledDates', {});
	if (selected && typeof selected === 'object' && 'times' in selected) {
		if (!Array.isArray(selected.times)) throw new Error('Scheduled Times must be a list of dates.');
		if (selected.times.length > 0) {
			return selected.times.map((item: unknown) => {
				const value = item && typeof item === 'object' && 'dateTime' in item ? item.dateTime : undefined;
				const timestamp = typeof value === 'string' ? Date.parse(value) : NaN;
				if (Number.isNaN(timestamp)) throw new Error('Each scheduled time needs a valid date and time.');
				return new Date(timestamp).toISOString();
			});
		}
	}
	return parseList(read('scheduledTimes', ''), 'Scheduled Times', /[,\n]+/);
}

function buildDraftBody(read: ParameterReader): Record<string, unknown> {
	const body: Record<string, unknown> = { is_draft: true };
	const group = read('groupId', '');
	const profiles = publishingIds(read('profileIds', ''), 'Customer Profile IDs');
	const tags = publishingIds(read('tagIds', ''), 'Tag IDs');
	const text = read('draftText', '');
	const scheduledTimes = draftScheduledTimes(read);
	const media = read('draftMedia', '');
	if (typeof group === 'number' || (typeof group === 'string' && group.trim())) {
		body.group_id = positiveInteger(group, 'Group ID');
	}
	if (profiles.length > 0) body.customer_profile_ids = profiles;
	if (tags.length > 0) body.tag_ids = tags;
	if (typeof text === 'string' && text !== '') body.text = text;
	if (scheduledTimes.length > 0) body.delivery = { type: 'SCHEDULED', scheduled_times: scheduledTimes };
	if (media !== '' && media !== undefined && media !== null) {
		const items = typeof media === 'string' ? parseJson(media, 'Media JSON') : media;
		if (!Array.isArray(items)) throw new Error('Media JSON must be an array of media objects.');
		body.media = items;
	}
	return body;
}

export function buildOperationBody(operation: string, read: ParameterReader): Record<string, unknown> {
	if (operation === 'createDraft') return buildDraftBody(read);
	const fields = operationDefinitions[operation]?.bodyParameters ?? [];
	const body: Record<string, unknown> = {};

	for (const { field, displayName } of listFields) {
		if (!fields.includes(field)) continue;
		const values = parseList(read(field, ''), displayName, /[,\n]+/);
		if (values.length > 0) body[field] = values;
	}
	if (fields.includes('filters')) {
		const filters = parseList(read('filters', ''), 'Filters', /\r?\n/);
		if (filters.length > 0) body.filters = filters;
	}
	if (fields.includes('timezone')) {
		const timezone = read('timezone', '');
		if (typeof timezone === 'string' && timezone.trim()) body.timezone = timezone.trim();
	}
	if (fields.includes('scale_metrics_with_reposts') && read('scaleMetricsWithReposts', false) === true) {
		body.scale_metrics_with_reposts = true;
	}
	if (fields.includes('limit')) {
		const pageSize = read('pageSize', 0);
		const label = operation === 'getListeningMetrics' ? 'Result Limit' : 'Page Size';
		if (pageSize !== 0 && pageSize !== '') body.limit = positiveInteger(pageSize, label);
	}
	if (fields.includes('page')
		&& (operation !== 'getPostAnalytics' || read('postPaginationMode', 'page') === 'page')) {
		body.page = positiveInteger(read('page', 1), 'Starting Page');
	}
	if (fields.includes('page_cursor')) {
		const cursor = read('pageCursor', '');
		if (typeof cursor === 'string' && cursor.trim()) body.page_cursor = cursor.trim();
	}
	return body;
}
