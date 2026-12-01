const assert = require('node:assert/strict');
const test = require('node:test');
const { draftLoadOptions, profilesInDraftGroup } = require('../dist/nodes/SproutSocial/draftOptions.js');

const profiles = [
	{ customer_profile_id: 14, name: 'Main', network_type: 'instagram', groups: [20] },
	{ customer_profile_id: '13', name: 'News', network_type: 'X', groups: [{ group_id: '20' }] },
	{ customer_profile_id: 12, name: 'Backup', network_type: 'twitter', groups: ['20'] },
	{ customer_profile_id: 19, name: 'Other', network_type: 'facebook', groups: [30] },
];

function context(parameters, results) {
	const requests = [];
	return {
		requests,
		getCurrentNodeParameter: (key) => parameters[key],
		helpers: {
			async httpRequestWithAuthentication(credential, options) {
				requests.push({ credential, options });
				assert.equal(options.method, 'GET');
				assert.equal(options.disableFollowRedirect, true);
				assert.ok(options.url.startsWith('https://api.sproutsocial.com/'));
				assert.ok(results.length, `Unexpected request to ${options.url}`);
				return results.shift();
			},
		},
	};
}

const ok = (data) => ({ statusCode: 200, body: { data } });

test('draft lookups list account and calendar names with string values and safely use the sole account', async () => {
	const customers = [{ customer_id: 45, name: 'Filing' }];
	const lookup = context({ authentication: 'oauthClientCredentials' }, [ok(customers), ok(customers), ok([
		{ group_id: 20, name: 'Zebras' }, { group_id: 10, name: 'Antelopes' },
		{ group_id: 20, name: 'Zebras' }, { group_id: null, name: 'Broken' },
	])]);
	assert.deepEqual(await draftLoadOptions.getDraftCustomers.call(lookup), [{ name: 'Filing', value: '45' }]);
	assert.deepEqual(await draftLoadOptions.getDraftGroups.call(lookup), [
		{ name: 'Antelopes', value: '10' }, { name: 'Zebras', value: '20' },
	]);
	assert.deepEqual(lookup.requests.map(({ options }) => new URL(options.url).pathname), [
		'/v1/metadata/client', '/v1/metadata/client', '/v1/45/metadata/customer/groups',
	]);
	assert.ok(lookup.requests.every(({ credential }) => credential === 'sproutSocialOAuth2ClientCredentialsApi'));
});

test('draft lookups preserve separate accounts and filter networks and profiles by calendar and network', async () => {
	const multipleAccounts = context({}, [ok([{ customer_id: 41 }, { customer_id: 45 }])]);
	assert.deepEqual(await draftLoadOptions.getDraftGroups.call(multipleAccounts), []);
	assert.equal(multipleAccounts.requests.length, 1);
	const lookup = context({ customerId: '45', groupId: '20', draftNetwork: 'twitter' }, [ok(profiles), ok(profiles)]);
	assert.deepEqual(await draftLoadOptions.getDraftNetworks.call(lookup), [
		{ name: 'All Networks', value: 'all' }, { name: 'Instagram', value: 'instagram' }, { name: 'X', value: 'twitter' },
	]);
	assert.deepEqual(await draftLoadOptions.getDraftProfiles.call(lookup), [
		{ name: 'Backup (X)', value: '12' }, { name: 'News (X)', value: '13' },
	]);
	assert.deepEqual(profilesInDraftGroup(profiles, '20'), profiles.slice(0, 3));
	assert.ok(lookup.requests.every(({ options }) => new URL(options.url).pathname === '/v1/45/metadata/customer'));
});

test('draft tags include only active labels available to the selected calendar', async () => {
	const lookup = context({ customerId: '45', groupId: '20' }, [ok([
		{ tag_id: 91, text: 'Archived', active: false, any_group: true },
		{ tag_id: 92, text: 'Global', active: true, any_group: true },
		{ tag_id: 93, text: 'Internal', active: true, any_group: false, groups: [20] },
		{ tag_id: 94, text: 'Other', active: true, any_group: false, groups: [30] },
		{ tag_id: 95, text: 'Legacy', groups: [{ id: '20' }] },
	])]);
	assert.deepEqual(await draftLoadOptions.getDraftTags.call(lookup), [
		{ name: 'Global', value: '92' }, { name: 'Internal', value: '93' }, { name: 'Legacy', value: '95' },
	]);
	assert.equal(new URL(lookup.requests[0].options.url).pathname, '/v1/45/metadata/customer/tags');
});

test('draft selectors skip dependent requests until the account and calendar inputs resolve', async () => {
	const missingGroup = context({ customerId: '45' }, []);
	assert.deepEqual(await draftLoadOptions.getDraftProfiles.call(missingGroup), []);
	assert.deepEqual(await draftLoadOptions.getDraftTags.call(missingGroup), []);
	const unresolvedCustomer = context({ customerId: '={{ $json.account }}', groupId: '20' }, []);
	assert.deepEqual(await draftLoadOptions.getDraftProfiles.call(unresolvedCustomer), []);
	assert.deepEqual(await draftLoadOptions.getDraftNetworks.call(unresolvedCustomer), [{ name: 'All Networks', value: 'all' }]);
	assert.equal(missingGroup.requests.length + unresolvedCustomer.requests.length, 0);
});
