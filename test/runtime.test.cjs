const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { test } = require('node:test');
const { SproutSocial } = require('../dist/nodes/SproutSocial/SproutSocial.node.js');
const { partSize } = require('../dist/nodes/SproutSocial/api.js');

const success = (data) => ({ statusCode: 200, headers: {}, body: { data } });
const prefix = 'https://api.sproutsocial.com';

function fixture(parameters, replies, { fail = false, file, fileStream } = {}) {
	const calls = [];
	const inputs = Array.isArray(parameters) ? parameters : [parameters];
	const context = {
		getInputData: () => inputs.map(() => ({ json: {} })),
		getNodeParameter: (name, index, fallback) => inputs[index][name] ?? fallback,
		getExecutionCancelSignal: () => undefined,
		continueOnFail: () => fail,
		getNode: () => ({ id: 'sprout', name: 'Sprout Social', type: 'n8n-nodes-sprout-social.sproutSocial', typeVersion: 1 }),
		helpers: {
			async httpRequestWithAuthentication(credential, options) {
				calls.push({ credential, ...options });
				assert.ok(replies.length, `Unexpected request ${options.method} ${options.url}`);
				return replies.shift();
			},
			assertBinaryData: (_index, property) => {
				assert.equal(property, 'data');
				assert.ok(file || fileStream);
				return { fileName: 'example.png', mimeType: 'image/png', id: fileStream ? 'test-stream' : undefined };
			},
			getBinaryDataBuffer: async () => file,
			getBinaryStream: async () => Readable.from(fileStream),
		},
	};
	const run = async () => (await new SproutSocial().execute.call(context))[0];
	return { calls, run };
}

function multipartBytes(call) {
	assert.match(call.headers['Content-Type'], /^multipart\/form-data; boundary=/);
	const boundary = call.headers['Content-Type'].split('boundary=')[1];
	const start = call.body.indexOf('\r\n\r\n') + 4;
	const end = call.body.lastIndexOf(`\r\n--${boundary}--\r\n`);
	assert.ok(end >= start);
	return call.body.subarray(start, end);
}

test('discovers the sole customer once and links v1 and v2 results to each incoming item', async () => {
	const { run, calls } = fixture([
		{ operation: 'getProfiles' }, { operation: 'getProfilesV2' },
	], [success([{ customer_id: 123 }]), success([{ profile_id: 1 }]), success([{ profile_id: 2 }])]);
	assert.deepEqual(await run(), [
		{ json: { profile_id: 1 }, pairedItem: { item: 0 } },
		{ json: { profile_id: 2 }, pairedItem: { item: 1 } },
	]);
	assert.deepEqual(calls.map(({ method, url }) => `${method} ${url.slice(prefix.length)}`), [
		'GET /v1/metadata/client', 'GET /v1/123/metadata/customer', 'GET /v2/123/metadata/customer',
	]);
});

test('supports native OAuth credentials and both standard and bare-array responses', async () => {
	const { run, calls } = fixture([
		{ operation: 'getTopics', customerId: 1, authentication: 'oauthClientCredentials' },
		{ operation: 'getCustomers', authentication: 'oauthUser' },
	], [{ statusCode: 200, body: [{ topic_id: 1 }] }, success([{ customer_id: 2 }])]);
	assert.deepEqual((await run()).map(({ json }) => json), [{ topic_id: 1 }, { customer_id: 2 }]);
	assert.deepEqual(calls.map(({ credential }) => credential), ['sproutSocialOAuth2ClientCredentialsApi', 'sproutSocialOAuth2Api']);
	assert.deepEqual(calls[0].ignoreHttpStatusErrors, { ignore: true, except: [401] });
});

test('honors starting page, advanced override and result limits across pages', async () => {
	const { run, calls } = fixture({
		operation: 'getProfileAnalytics', customerId: '10', page: 2, returnAll: false, limit: 3,
		advancedBody: { filters: ['customer_profile_id.eq(11)'], metrics: ['impressions'] },
	}, [
		{ ...success([]), body: { data: [{ id: 1 }, { id: 2 }], paging: { current_page: 2, total_pages: 4 } } },
		{ ...success([]), body: { data: [{ id: 3 }, { id: 4 }], paging: { current_page: 3, total_pages: 4 } } },
	]);
	assert.deepEqual((await run()).map(({ json }) => json.id), [1, 2, 3]);
	assert.deepEqual(calls.map(({ body }) => body.page), [2, 3]);
	assert.deepEqual(calls[1].body.filters, ['customer_profile_id.eq(11)']);
});

test('uses cursor pages for cases and returns the raw response from an explicitly selected Inbox cursor', async () => {
	const { run, calls } = fixture([
		{ operation: 'getCases', customerId: '10', pageCursor: 'first', advancedBody: { limit: 20 } },
		{ operation: 'getInboxMessages', customerId: '10', pageCursor: 'other', responseMode: 'nativeResponse' },
	], [
		{ statusCode: 200, body: { data: [{ case_id: 1 }], paging: { next_cursor: 'second' } } },
		success([{ case_id: 2 }]),
		{ statusCode: 200, headers: { 'x-sprout-request-id': 'test-id' }, body: { data: [], paging: { next_cursor: 'unused' } } },
	]);
	const output = await run();
	assert.deepEqual(calls.map(({ body }) => body.page_cursor), ['first', 'second', 'other']);
	assert.equal(calls[1].body.limit, 20);
	assert.deepEqual(output[2].json, {
		statusCode: 200, headers: { 'x-sprout-request-id': 'test-id' }, body: { data: [], paging: { next_cursor: 'unused' } },
	});
});

test('post GUID pagination works in both directions and uses empty rows instead of the total-pages count', async () => {
	for (const [mode, direction, condition] of [['guidAsc', 'asc', 'gt'], ['guidDesc', 'desc', 'lt']]) {
		const payload = { data: [{ guid: 'b' }], paging: { current_page: 1, total_pages: 1 } };
		const { run, calls } = fixture({
			operation: 'getPostAnalytics', customerId: '10', postPaginationMode: mode, startGuid: 'a',
			advancedBody: { fields: ['text'], filters: ['customer_profile_id.eq(12)'] },
		}, [{ statusCode: 200, body: payload }, success([])]);
		assert.deepEqual((await run()).map(({ json }) => json.guid), ['b']);
		assert.deepEqual(calls.map(({ body }) => [body.sort[0], body.filters[0], body.page]), [
			[`guid:${direction}`, `guid.${condition}(a)`, undefined],
			[`guid:${direction}`, `guid.${condition}(b)`, undefined],
		]);
		assert.deepEqual(calls[0].body.fields, ['guid', 'text']);
	}
});

test('draft remains a draft and a failed draft request is not replayed', async () => {
	const { run, calls } = fixture({
		operation: 'createDraft', customerId: '10', advancedBody: { is_draft: false, text: 'test draft' },
	}, [{ statusCode: 503, body: { error: 'Please retry later.' } }], { fail: true });
	assert.match((await run())[0].json.error, /HTTP 503/);
	assert.equal(calls.length, 1);
	assert.deepEqual(calls[0].body, { is_draft: true, text: 'test draft' });
});

test('retries a rate-limited read and preserves actionable account errors and the request ID', async () => {
	const rateLimit = { statusCode: 429, headers: { 'Retry-After': '0' }, body: {} };
	const notReady = { statusCode: 202, headers: { 'Retry-After': '0' }, body: {} };
	const forbidden = { statusCode: 403, headers: { 'X-Sprout-Request-ID': 'test-123' }, body: { error: 'Access denied' } };
	const { run, calls } = fixture([
		{ operation: 'getGroups', customerId: '10' }, { operation: 'getCases', customerId: '10' },
	], [rateLimit, notReady, success([{ group_id: 3 }]), forbidden], { fail: true });
	const output = await run();
	assert.equal(calls.length, 4);
	assert.deepEqual(output[0].json, { group_id: 3 });
	assert.match(output[1].json.error, /HTTP 403.*Access denied.*test-123/);
});

test('rejects a malformed page instead of returning silently truncated results', async () => {
	const { run } = fixture({ operation: 'getPostAnalytics', customerId: 10 }, [
		{ statusCode: 200, body: { data: [{ id: 1 }], paging: { current_page: 1, total_pages: 2 } } },
		{ statusCode: 200, body: {} },
	]);
	await assert.rejects(run, /no data array/);
});

test('uploads as binary or by URL, encodes the path and preserves an empty response for a successful part', async () => {
	const file = Buffer.from([0, 3, 10, 200, 255]);
	const { run, calls } = fixture([
		{ operation: 'uploadMedia', customerId: '10', mediaSource: 'url', mediaUrl: 'https://example.test/a.jpg' },
		{ operation: 'uploadMediaPart', customerId: '10', submissionId: 'a/b', partNumber: 2 },
	], [success([{ media_id: 'photo' }]), { statusCode: 200, body: '' }], { file });
	assert.deepEqual((await run()).map(({ json }) => json), [{ media_id: 'photo' }, { statusCode: 200, success: true }]);
	assert.match(calls[0].body.toString(), /name="media_url"/);
	assert.equal(multipartBytes(calls[0]).toString(), 'https://example.test/a.jpg');
	assert.match(calls[1].body.toString('latin1'), /name="media"; filename="example.png"/);
	assert.deepEqual(multipartBytes(calls[1]), file);
	assert.equal(calls[1].url, `${prefix}/v1/10/media/submission/a%2Fb/part/2`);
});

test('streams a multipart file in 5 MiB chunks and returns a resumable state when completion is pending', async () => {
	const first = Buffer.alloc(partSize + 1, 0x4c);
	const tail = Buffer.from([2, 7]);
	const pending = { submission_id: 's-1', wait_until: new Date(Date.now() + 60_000).toISOString() };
	const { run, calls } = fixture({ operation: 'uploadMultipart', customerId: 10, maxWaitSeconds: 1 }, [
		success([{ submission_id: 's-1' }]), { statusCode: 200 }, { statusCode: 202, body: { data: [pending] } },
	], { fileStream: [first, tail] });
	assert.deepEqual((await run())[0].json, pending);
	assert.deepEqual(calls.map(({ url }) => url.slice(prefix.length)), [
		'/v1/10/media/submission', '/v1/10/media/submission/s-1/part/2', '/v1/10/media/submission/s-1',
	]);
	assert.equal(multipartBytes(calls[0]).length, partSize);
	assert.deepEqual(multipartBytes(calls[1]), Buffer.from([0x4c, 2, 7]));
});

test('multipart completion polls after the wait timestamp and yields the media ID', async () => {
	const { run, calls } = fixture({ operation: 'completeMultipartUpload', customerId: 10, submissionId: 's-1', maxWaitSeconds: 3 }, [
		{ statusCode: 202, body: { data: [{ wait_until: new Date().toISOString() }] } },
		success([{ media_id: 'ready' }]),
	]);
	assert.deepEqual((await run())[0].json, { media_id: 'ready' });
	assert.equal(calls.length, 2);
});
