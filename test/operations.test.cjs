const assert = require('node:assert/strict');
const { test } = require('node:test');
const { NodeHelpers } = require('n8n-workflow');
const {
	buildOperationBody,
	operationDefinitions,
	operationProperties,
} = require('../dist/nodes/SproutSocial/operations.js');

const documentedRoutes = {
	getCustomers: 'GET /v1/metadata/client',
	getProfiles: 'GET /v1/{customerId}/metadata/customer',
	getProfilesV2: 'GET /v2/{customerId}/metadata/customer',
	getTags: 'GET /v1/{customerId}/metadata/customer/tags',
	getGroups: 'GET /v1/{customerId}/metadata/customer/groups',
	getUsers: 'GET /v1/{customerId}/metadata/customer/users',
	getTopics: 'GET /v1/{customerId}/metadata/customer/topics',
	getTeams: 'GET /v1/{customerId}/metadata/customer/teams',
	getCaseQueues: 'GET /v1/{customerId}/metadata/customer/queues',
	getProfileAnalytics: 'POST /v1/{customerId}/analytics/profiles',
	getPostAnalytics: 'POST /v1/{customerId}/analytics/posts',
	getListeningMessages: 'POST /v1/{customerId}/listening/topics/{topicId}/messages',
	getListeningMetrics: 'POST /v1/{customerId}/listening/topics/{topicId}/metrics',
	getInboxMessages: 'POST /v1/{customerId}/messages',
	createDraft: 'POST /v1/{customerId}/publishing/posts',
	getPublishingPost: 'GET /v1/{customerId}/publishing/posts/{publishingPostId}',
	uploadMedia: 'POST /v1/{customerId}/media/',
	startMultipartUpload: 'POST /v1/{customerId}/media/submission',
	uploadMediaPart: 'POST /v1/{customerId}/media/submission/{submissionId}/part/{partNumber}',
	completeMultipartUpload: 'GET /v1/{customerId}/media/submission/{submissionId}',
	getCases: 'POST /v1/{customerId}/cases/filter',
};

function resolveParameters(resource, operation, parameters = {}) {
	return NodeHelpers.getNodeParameters(
		operationProperties,
		{ resource, operation, ...parameters },
		true,
		false,
		null,
		null,
	);
}

function requestBody(operation, parameters) {
	return buildOperationBody(operation, (name, fallback) => parameters[name] ?? fallback);
}

test('every official route has an operation and every operation appears in the n8n editor', () => {
	const { uploadMultipart, ...definitions } = operationDefinitions;
	const routes = Object.fromEntries(
		Object.entries(definitions).map(([name, { method, path }]) => [name, `${method} ${path}`]),
	);
	assert.deepEqual(routes, documentedRoutes);
	assert.equal(uploadMultipart.kind, 'multipart');
	assert.equal(uploadMultipart.path, definitions.startMultipartUpload.path);

	const shown = [];
	for (const menu of operationProperties.filter(({ name }) => name === 'operation')) {
		const [resource] = menu.displayOptions.show.resource;
		for (const { value } of menu.options) {
			const parameters = resolveParameters(resource, value);
			assert.equal(parameters.operation, value);
			for (const [, token] of operationDefinitions[value].path.matchAll(/\{(\w+)\}/g)) {
				assert.ok(Object.hasOwn(parameters, token), `${value} must expose its ${token} path parameter`);
			}
			shown.push(value);
		}
	}
	assert.deepEqual(shown.sort(), Object.keys(operationDefinitions).sort());
});

test('n8n resolves dependent operation fields and hides unrelated parameters', () => {
	assert.equal(resolveParameters('metadata', 'getCustomers').customerId, undefined);
	assert.equal(resolveParameters('analytics', 'getPostAnalytics').page, 1);
	const seek = resolveParameters('analytics', 'getPostAnalytics', {
		postPaginationMode: 'guidAsc',
		startGuid: '123',
	});
	assert.equal(seek.page, undefined);
	assert.equal(seek.startGuid, '123');

	const topic = resolveParameters('listening', 'getListeningMetrics', {
		topicId: '4',
		dimensions: 'network',
		scaleMetricsWithReposts: true,
		pageSize: 5,
	});
	assert.equal(topic.page, undefined);
	assert.equal(topic.pageSize, 5);
	assert.equal(topic.dimensions, 'network');
	assert.equal(topic.scaleMetricsWithReposts, true);

	assert.equal(resolveParameters('media', 'uploadMedia').mediaUrl, undefined);
	assert.equal(resolveParameters('media', 'uploadMedia', {
		mediaSource: 'url',
		mediaUrl: 'https://example.test/a.jpg',
	}).mediaUrl, 'https://example.test/a.jpg');
	assert.equal(resolveParameters('media', 'uploadMediaPart').mediaSource, undefined);
});

test('analytics sends exact API names and preserves filter expressions containing commas', () => {
	const filters = [
		'customer_profile_id.eq(12345,67890)',
		'reporting_period.in(2026-01-01...2026-02-01)',
	];
	assert.deepEqual(requestBody('getProfileAnalytics', {
		filters: filters.join('\n'),
		metrics: 'impressions,likes',
		page: 3,
		pageSize: 90,
	}), { filters, metrics: ['impressions', 'likes'], page: 3, limit: 90 });

	assert.deepEqual(requestBody('getPostAnalytics', {
		filters: ['customer_profile_id.eq(12345,67890)'],
		fields: '["guid","perma_link"]',
		postPaginationMode: 'guidAsc',
		page: 3,
		pageSize: 8,
		timezone: 'Europe/Madrid',
	}), {
		filters: ['customer_profile_id.eq(12345,67890)'],
		fields: ['guid', 'perma_link'],
		limit: 8,
		timezone: 'Europe/Madrid',
	});
});

test('Listening, Inbox, and Cases use their documented pagination styles', () => {
	const listeningFilter = 'explicit_label.exists(false), explicit_label.eq(false)';
	assert.deepEqual(requestBody('getListeningMessages', {
		fields: 'content_category, created_time',
		filters: listeningFilter,
		metrics: 'quote_count',
		sort: 'created_time:asc',
		scaleMetricsWithReposts: true,
		pageSize: 100,
		page: 2,
	}), {
		fields: ['content_category', 'created_time'],
		filters: [listeningFilter],
		metrics: ['quote_count'],
		sort: ['created_time:asc'],
		scale_metrics_with_reposts: true,
		limit: 100,
		page: 2,
	});
	assert.deepEqual(requestBody('getListeningMetrics', {
		dimensions: 'created_time.by(day),sentiment',
		metrics: 'message_count',
		sort: 'created_time:asc',
		scaleMetricsWithReposts: true,
		page: 3,
		pageSize: 5,
	}), {
		dimensions: ['created_time.by(day)', 'sentiment'],
		metrics: ['message_count'],
		sort: ['created_time:asc'],
		scale_metrics_with_reposts: true,
		limit: 5,
	});
	assert.deepEqual(requestBody('getInboxMessages', {
		filters: 'message_id.eq(t:1234,p:5678)',
		fields: 'publishing_post_id',
		pageCursor: 'abc==',
	}), {
		filters: ['message_id.eq(t:1234,p:5678)'],
		fields: ['publishing_post_id'],
		page_cursor: 'abc==',
	});
	assert.deepEqual(requestBody('getCases', {
		filters: 'case_id.eq(42)',
		sort: 'updated_time:desc',
		pageCursor: 'abc==',
		pageSize: 10,
	}), {
		filters: ['case_id.eq(42)'],
		sort: ['updated_time:desc'],
		limit: 10,
		page_cursor: 'abc==',
	});
});

test('draft forms serialize identifiers, future delivery, and ordered media with tracking', () => {
	const media = [
		{ media_id: 'photo-id', media_type: 'PHOTO' },
		{
			media_id: 'video-id',
			media_type: 'VIDEO',
			facebook: {
				tracking: { universal_video_id: 'season-27', custom_labels: ['A', 'B'] },
			},
		},
	];
	assert.deepEqual(requestBody('createDraft', {
		groupId: '1202',
		profileIds: '[12,"34"]',
		tagIds: '1,2\n3',
		draftText: '  draft content  ',
		scheduledTimes: '2027-01-01T10:00:00Z, 2027-01-02T10:00:00Z',
		draftMedia: JSON.stringify(media),
	}), {
		is_draft: true,
		group_id: 1202,
		customer_profile_ids: [12, 34],
		tag_ids: [1, 2, 3],
		text: '  draft content  ',
		delivery: {
			type: 'SCHEDULED',
			scheduled_times: ['2027-01-01T10:00:00Z', '2027-01-02T10:00:00Z'],
		},
		media,
	});
	assert.deepEqual(requestBody('createDraft', { profileIds: 12 }), {
		is_draft: true,
		customer_profile_ids: [12],
	});
});

test('invalid guided values point to the parameter that needs correction', () => {
	assert.throws(
		() => requestBody('getPostAnalytics', { filters: '[bad' }),
		/Filters is not valid JSON/,
	);
	assert.throws(
		() => requestBody('createDraft', { groupId: 'abc' }),
		/Group ID must be a positive integer/,
	);
	assert.throws(
		() => requestBody('createDraft', { draftMedia: '{}' }),
		/Media JSON must be an array/,
	);
});
