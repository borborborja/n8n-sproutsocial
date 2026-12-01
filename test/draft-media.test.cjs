const assert = require('node:assert/strict');
const { test } = require('node:test');
const { SproutSocial } = require('../dist/nodes/SproutSocial/SproutSocial.node.js');

const api = 'https://api.sproutsocial.com/v1/10';
const draft = { id: 'existing-draft-id' };
const photo = { media_id: 'photo-id', media_type: 'PHOTO' };

function success(...data) {
	return { statusCode: 200, headers: {}, body: { data } };
}

function draftFixture(parameters, replies, { file, version = 2 } = {}) {
	const input = {
		operation: 'createDraft',
		selectionMode: 'id',
		customerId: '10',
		groupId: '20',
		profileIds: '30, 31',
		draftText: 'An example draft',
		...parameters,
	};
	const calls = [];
	const node = new SproutSocial();
	const context = {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (key, _index, fallback) => input[key] ?? fallback,
		getExecutionCancelSignal: () => undefined,
		continueOnFail: () => true,
		getNode: () => ({ name: 'Sprout Social', type: 'n8n-nodes-sprout-social.sproutSocial', typeVersion: version }),
		helpers: {
			async httpRequestWithAuthentication(credential, options) {
				assert.equal(credential, 'sproutSocialApi');
				const reply = replies[calls.length];
				calls.push(options);
				assert.ok(reply, `Unexpected request ${options.method} ${options.url}`);
				return reply;
			},
			assertBinaryData(index, property) {
				assert.equal(index, 0);
				if (file?.property !== property) throw new Error(`Missing binary property ${property}`);
				return { fileName: 'draft-photo.png', mimeType: 'image/png' };
			},
			async getBinaryDataBuffer(index, property) {
				assert.equal(index, 0);
				assert.equal(property, file?.property);
				return file.bytes;
			},
		},
	};
	const run = async () => (await node.execute.call(context))[0];
	return { calls, run };
}

function multipartContent(call) {
	const contentType = call.headers['Content-Type'];
	assert.match(contentType, /^multipart\/form-data; boundary=/);
	const boundary = contentType.split('boundary=')[1];
	const headersEnd = call.body.indexOf('\r\n\r\n');
	assert.ok(headersEnd >= 0);
	const bodyEnd = call.body.lastIndexOf(`\r\n--${boundary}--\r\n`);
	assert.ok(bodyEnd > headersEnd);
	return {
		headers: call.body.subarray(0, headersEnd).toString(),
		bytes: call.body.subarray(headersEnd + 4, bodyEnd),
	};
}

test('uploads the selected binary photo ahead of the draft and keeps existing media order', async () => {
	const existing = { media_id: 'previous-video-id', media_type: 'VIDEO' };
	const file = { property: 'image', bytes: Buffer.from([137, 80, 78, 71, 0, 255]) };
	const { run, calls } = draftFixture({
		photoSource: 'binary',
		photoBinaryPropertyName: 'image',
		advancedBody: { is_draft: false, media: [existing] },
	}, [success({ media_id: photo.media_id }), success(draft)], { file });

	assert.deepEqual(await run(), [{ json: draft, pairedItem: { item: 0 } }]);
	assert.deepEqual(calls.map(({ method, url }) => [method, url]), [
		['POST', `${api}/media/`],
		['POST', `${api}/publishing/posts`],
	]);
	const form = multipartContent(calls[0]);
	assert.match(form.headers, /name="media"; filename="draft-photo\.png"/);
	assert.match(form.headers, /Content-Type: image\/png/);
	assert.deepEqual(form.bytes, file.bytes);
	assert.deepEqual(calls[1].body, {
		is_draft: true,
		group_id: 20,
		customer_profile_ids: [30, 31],
		text: 'An example draft',
		media: [existing, photo],
	});
});

test('uploads a public photo URL without reading binary data', async () => {
	const photoUrl = 'https://example.test/a-photo.jpg';
	const { run, calls } = draftFixture({ photoSource: 'url', photoUrl }, [success({ media_id: photo.media_id }), success(draft)]);

	assert.deepEqual((await run())[0].json, draft);
	assert.equal(calls.length, 2);
	assert.equal(calls[0].url, `${api}/media/`);
	const form = multipartContent(calls[0]);
	assert.match(form.headers, /name="media_url"/);
	assert.equal(form.bytes.toString(), photoUrl);
	assert.deepEqual(calls[1].body.media, [photo]);
});

test('validates list-selected profiles against the calendar before uploading the photo', async () => {
	const profiles = success(
		{ customer_profile_id: 30, groups: [20] },
		{ customer_profile_id: '31', groups: [{ group_id: '20' }, { group_id: '21' }] },
	);
	const { run, calls } = draftFixture({
		selectionMode: 'list',
		profileIds: ['30', '31'],
		photoSource: 'url',
		photoUrl: 'https://example.test/a-photo.jpg',
	}, [profiles, success({ media_id: photo.media_id }), success(draft)]);

	assert.deepEqual((await run())[0].json, draft);
	assert.deepEqual(calls.map(({ method, url }) => [method, url]), [
		['GET', `${api}/metadata/customer`],
		['POST', `${api}/media/`],
		['POST', `${api}/publishing/posts`],
	]);
	assert.equal(calls[2].body.group_id, 20);
	assert.deepEqual(calls[2].body.customer_profile_ids, [30, 31]);
	assert.deepEqual(calls[2].body.media, [photo]);
});

test('rejects a stale list-selected profile from another calendar before sending any writes', async () => {
	const profiles = success(
		{ customer_profile_id: 30, groups: [20] },
		{ customer_profile_id: 31, groups: [21] },
	);
	const { run, calls } = draftFixture({
		selectionMode: 'list',
		profileIds: ['30', '31'],
		photoSource: 'url',
		photoUrl: 'https://example.test/a-photo.jpg',
	}, [profiles]);

	assert.match((await run())[0].json.error, /Select profiles that belong to the chosen calendar group/);
	assert.deepEqual(calls.map(({ method, url }) => [method, url]), [['GET', `${api}/metadata/customer`]]);
});

test('rejects a failed photo upload without sending the draft', async () => {
	const { run, calls } = draftFixture({
		photoSource: 'url', photoUrl: 'https://example.test/invalid.jpg',
	}, [{ statusCode: 400, headers: {}, body: { error: 'Unsupported photo' } }]);

	assert.match((await run())[0].json.error, /HTTP 400.*Unsupported photo/);
	assert.deepEqual(calls.map(({ url }) => url), [`${api}/media/`]);
});

test('rejects a successful photo upload response without a media ID', async () => {
	const { run, calls } = draftFixture({
		photoSource: 'url', photoUrl: 'https://example.test/a-photo.jpg',
	}, [success({})]);

	assert.match((await run())[0].json.error, /media[_ ]id/i);
	assert.deepEqual(calls.map(({ url }) => url), [`${api}/media/`]);
});

test('keeps existing draft workflows with manual media on a single request', async () => {
	const { run, calls } = draftFixture({ draftMedia: JSON.stringify([photo]) }, [success(draft)], { version: 1 });

	assert.deepEqual((await run())[0].json, draft);
	assert.deepEqual(calls.map(({ url }) => url), [`${api}/publishing/posts`]);
	assert.deepEqual(calls[0].body.media, [photo]);
});
