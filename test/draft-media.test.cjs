const assert = require('node:assert/strict');
const { test } = require('node:test');
const { SproutSocial } = require('../dist/nodes/SproutSocial/SproutSocial.node.js');

const api = 'https://api.sproutsocial.com/v1/10';
const draft = { id: 'existing-draft-id' };
const photo = { media_id: 'photo-id', media_type: 'PHOTO' };

function success(...data) {
	return { statusCode: 200, headers: {}, body: { data } };
}

function draftFixture(parameters, replies, { file, files = [], version = 2 } = {}) {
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
	const attachments = new Map((file ? [file, ...files] : files).map((attachment) => [attachment.property, attachment]));
	const binary = Object.fromEntries([...attachments].map(([property, attachment]) => [property, {
		data: '',
		fileName: attachment.fileName ?? 'draft-photo.png',
		mimeType: attachment.mimeType ?? 'image/png',
	}]));
	const node = new SproutSocial();
	const context = {
		getInputData: () => [{ json: {}, binary }],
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
				if (!attachments.has(property)) throw new Error(`Missing binary property ${property}`);
				return binary[property];
			},
			async getBinaryDataBuffer(index, property) {
				assert.equal(index, 0);
				assert.ok(attachments.has(property));
				return attachments.get(property).bytes;
			},
		},
	};
	const run = async () => (await node.execute.call(context))[0];
	return { calls, run };
}

const packshotUrls = [
	'https://example.test/one.jpg?token=red,green&size=100',
	'https://example.test/two.jpg',
	'https://example.test/three.jpg',
];
const listedProfile = { selectionMode: 'list', profileIds: ['30'] };
const instagramProfiles = success({ customer_profile_id: 30, groups: [20], network_type: 'instagram' });
const uploadedPhotos = ['new-first', 'new-second', 'new-third'].map((media_id) => ({ media_id, media_type: 'PHOTO' }));

test('directs a URL entered as the source to the separate Photo URLs field', async () => {
	const { run, calls } = draftFixture({ photoSource: packshotUrls[0] }, []);
	assert.match((await run())[0].json.error, /select Public URLs and enter them in Photo URLs/);
	assert.deepEqual(calls, []);
});

test('uploads newline, JSON and native arrays of photo URLs in order without splitting signed URLs at commas', async () => {
	for (const photoUrl of [packshotUrls.join('\r\n'), JSON.stringify(packshotUrls), packshotUrls]) {
		const { run, calls } = draftFixture({ ...listedProfile, photoSource: 'url', photoUrl }, [
			instagramProfiles,
			...uploadedPhotos.map(({ media_id }) => success({ media_id })),
			success(draft),
		]);

		assert.deepEqual((await run())[0].json, draft);
		const uploads = calls.filter(({ url }) => url === `${api}/media/`);
		assert.deepEqual(uploads.map((call) => multipartContent(call).bytes.toString()), packshotUrls);
		assert.equal(calls.at(-1).url, `${api}/publishing/posts`);
		assert.deepEqual(calls.at(-1).body.media, uploadedPhotos);
	}
});

test('uploads mixed binary and URL photos in the configured order after existing attachments', async () => {
	const cover = { property: 'cover', bytes: Buffer.from([137, 80, 78, 71]) };
	const { run, calls } = draftFixture({
		...listedProfile,
		photoSource: 'multiple',
		photos: { items: [
			{ source: 'binary', binaryPropertyName: 'cover' },
			{ source: 'url', url: packshotUrls[0] },
		] },
		draftMedia: JSON.stringify([photo]),
	}, [instagramProfiles, success(uploadedPhotos[0]), success(uploadedPhotos[1]), success(draft)], { file: cover });

	assert.deepEqual((await run())[0].json, draft);
	const uploads = calls.filter(({ url }) => url === `${api}/media/`).map(multipartContent);
	assert.match(uploads[0].headers, /name="media"/);
	assert.deepEqual(uploads[0].bytes, cover.bytes);
	assert.match(uploads[1].headers, /name="media_url"/);
	assert.equal(uploads[1].bytes.toString(), packshotUrls[0]);
	assert.deepEqual(calls.at(-1).body.media, [photo, ...uploadedPhotos.slice(0, 2)]);
});

test('collects matching binary photos in natural field order and skips other files', async () => {
	const files = [
		{ property: 'photo_10', bytes: Buffer.from([10]) },
		{ property: 'another_photo', bytes: Buffer.from([12]) },
		{ property: 'photo_2', bytes: Buffer.from([2]) },
		{ property: 'photo_1', mimeType: 'application/pdf', bytes: Buffer.from([1]) },
		{ property: 'photo_0', bytes: Buffer.from([0]) },
	];
	const { run, calls } = draftFixture({ ...listedProfile, photoSource: 'allBinary', photoBinaryPrefix: 'photo_' }, [
		instagramProfiles,
		...uploadedPhotos.map((upload) => success(upload)),
		success(draft),
	], { files });

	assert.deepEqual((await run())[0].json, draft);
	const uploads = calls.filter(({ url }) => url === `${api}/media/`);
	assert.deepEqual(uploads.map((call) => multipartContent(call).bytes[0]), [0, 2, 10]);
	assert.deepEqual(calls.at(-1).body.media, uploadedPhotos);
});

test('rejects a malformed later URL before writing any attachment or draft', async () => {
	const { run, calls } = draftFixture({
		...listedProfile,
		photoSource: 'url',
		photoUrl: `${packshotUrls[0]}\nnot-a-photo-url`,
	}, []);

	assert.match((await run())[0].json.error, /public|https|valid.*url/i);
	assert.deepEqual(calls, []);
});

test('stops at a failed second upload and never creates a partial draft', async () => {
	const { run, calls } = draftFixture({
		...listedProfile,
		photoSource: 'url',
		photoUrl: packshotUrls,
	}, [
		instagramProfiles,
		success(uploadedPhotos[0]),
		{ statusCode: 400, headers: {}, body: { error: 'Second photo rejected' } },
	]);

	assert.match((await run())[0].json.error, /HTTP 400.*Second photo rejected/);
	assert.deepEqual(calls.map(({ method, url }) => [method, url]), [
		['GET', `${api}/metadata/customer`],
		['POST', `${api}/media/`],
		['POST', `${api}/media/`],
	]);
});

test('rejects a fifth photo for X even when the draft also targets an Instagram profile', async () => {
	const profiles = success(
		{ customer_profile_id: 30, groups: [20], network_type: 'instagram' },
		{ customer_profile_id: 31, groups: [20], network_type: 'twitter' },
	);
	const { run, calls } = draftFixture({
		selectionMode: 'list',
		profileIds: ['30', '31'],
		photoSource: 'url',
		photoUrl: [...packshotUrls, 'https://example.test/four.jpg'],
		draftMedia: JSON.stringify([photo]),
	}, [profiles]);

	const { json } = (await run())[0];
	assert.match(json.error, /\bX\b/i);
	assert.match(json.error, /\b4\b/);
	assert.deepEqual(calls.map(({ method, url }) => [method, url]), [['GET', `${api}/metadata/customer`]]);
});

test('allows more than four photos when every selected network supports them', async () => {
	const photoUrls = [...packshotUrls, 'https://example.test/four.jpg', 'https://example.test/five.jpg'];
	const media = photoUrls.map((_url, index) => ({ media_id: `image-${index}`, media_type: 'PHOTO' }));
	const { run, calls } = draftFixture({
		profileIds: '30',
		photoSource: 'url',
		photoUrl: photoUrls.join('\n'),
	}, [instagramProfiles, ...media.map((upload) => success(upload)), success(draft)]);

	assert.deepEqual((await run())[0].json, draft);
	assert.equal(calls.filter(({ url }) => url === `${api}/media/`).length, 5);
	assert.deepEqual(calls.at(-1).body.media, media);
});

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
