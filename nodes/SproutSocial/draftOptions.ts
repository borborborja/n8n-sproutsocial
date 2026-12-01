import type { ILoadOptionsFunctions, INodePropertyOptions } from 'n8n-workflow';
import { apiOrigin, record, resolvePath, rows, SproutHttpError } from './api';
import type { ApiResponse } from './api';
import { operationDefinitions } from './operations';

export const credentialNames = {
	apiToken: 'sproutSocialApi',
	oauthClientCredentials: 'sproutSocialOAuth2ClientCredentialsApi',
	oauthUser: 'sproutSocialOAuth2Api',
} as const;

const networkNames: Record<string, string> = {
	bluesky: 'Bluesky',
	facebook: 'Facebook',
	google_my_business: 'Google Business Profile',
	instagram: 'Instagram',
	linkedin: 'LinkedIn',
	pinterest: 'Pinterest',
	threads: 'Threads',
	tiktok: 'TikTok',
	twitter: 'X',
	youtube: 'YouTube',
};

function displayText(value: unknown): string | undefined {
	return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function numericId(value: unknown): string | undefined {
	const candidate = typeof value === 'number' && Number.isSafeInteger(value)
		? String(value)
		: displayText(value);
	return candidate && /^[1-9]\d*$/.test(candidate) ? candidate : undefined;
}

function groupsInclude(groups: unknown, groupId: string): boolean {
	return Array.isArray(groups) && groups.some((group) => {
		const fields = record(group);
		return numericId(fields.group_id ?? fields.id ?? group) === groupId;
	});
}

export function profilesInDraftGroup(profiles: unknown[], groupId: string): Array<Record<string, unknown>> {
	return profiles.map(record).filter((profile) => groupsInclude(profile.groups, groupId));
}

function normalizeNetwork(value: unknown): string | undefined {
	const key = displayText(value)?.toLowerCase().replace(/[\s-]+/g, '_');
	if (!key || !/^[a-z][a-z0-9_]*$/.test(key)) return undefined;
	return key === 'x' ? 'twitter' : key;
}

function networkName(key: string): string {
	if (Object.hasOwn(networkNames, key)) return networkNames[key];
	return key.split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
}

function sortAndDeduplicate(options: INodePropertyOptions[]): INodePropertyOptions[] {
	return [...new Map(options.map((option) => [option.value, option])).values()]
		.sort((first, second) => first.name.localeCompare(second.name, undefined, { numeric: true }));
}

function namedOptions(
	entries: unknown[],
	idField: string,
	getName: (entry: Record<string, unknown>) => string | undefined,
): INodePropertyOptions[] {
	const options: INodePropertyOptions[] = [];
	for (const value of entries) {
		const entry = record(value);
		const id = numericId(entry[idField] ?? entry.id);
		if (id) options.push({ name: getName(entry) ?? id, value: id });
	}
	return sortAndDeduplicate(options);
}

async function getMetadata(context: ILoadOptionsFunctions, path: string, customerId?: string): Promise<unknown[]> {
	const authentication = String(context.getCurrentNodeParameter('authentication') ?? 'apiToken');
	if (!Object.hasOwn(credentialNames, authentication)) throw new Error('Choose a Sprout Social authentication method.');
	const credential = credentialNames[authentication as keyof typeof credentialNames];
	const endpoint = resolvePath(path, () => customerId);
	const response = await context.helpers.httpRequestWithAuthentication.call(context, credential, {
		method: 'GET',
		url: `${apiOrigin}${endpoint}`,
		headers: { Accept: 'application/json' },
		encoding: 'json',
		returnFullResponse: true,
		disableFollowRedirect: true,
		ignoreHttpStatusErrors: credential === credentialNames.apiToken ? true : { ignore: true, except: [401] },
		timeout: 15_000,
	}) as ApiResponse;
	if (response.statusCode < 200 || response.statusCode >= 300) throw new SproutHttpError(response);
	return rows(response.body) ?? [];
}

async function selectedCustomer(context: ILoadOptionsFunctions): Promise<string | undefined> {
	const current = context.getCurrentNodeParameter('customerId');
	if (current !== undefined && current !== null && current !== '') return numericId(current);
	const customers = await getMetadata(context, operationDefinitions.getCustomers.path);
	if (customers.length === 1) return numericId(record(customers[0]).customer_id);
	return undefined;
}

async function selectedGroupMetadata(
	context: ILoadOptionsFunctions,
	path: string,
): Promise<{ groupId: string; entries: unknown[] } | undefined> {
	const groupId = numericId(context.getCurrentNodeParameter('groupId'));
	if (!groupId) return undefined;
	const customerId = await selectedCustomer(context);
	if (!customerId) return undefined;
	return { groupId, entries: await getMetadata(context, path, customerId) };
}

export const draftLoadOptions = {
	async getDraftCustomers(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const customers = await getMetadata(this, operationDefinitions.getCustomers.path);
		return namedOptions(customers, 'customer_id', (entry) => displayText(entry.name));
	},
	async getDraftGroups(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const customerId = await selectedCustomer(this);
		if (!customerId) return [];
		const groups = await getMetadata(this, operationDefinitions.getGroups.path, customerId);
		return namedOptions(groups, 'group_id', (entry) => displayText(entry.name));
	},
	async getDraftNetworks(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const group = await selectedGroupMetadata(this, operationDefinitions.getProfiles.path);
		const networks: INodePropertyOptions[] = [];
		if (group) {
			for (const profile of profilesInDraftGroup(group.entries, group.groupId)) {
				const network = normalizeNetwork(profile.network_type);
				if (network) networks.push({ name: networkName(network), value: network });
			}
		}
		return [{ name: 'All Networks', value: 'all' }, ...sortAndDeduplicate(networks)];
	},
	async getDraftProfiles(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const group = await selectedGroupMetadata(this, operationDefinitions.getProfiles.path);
		if (!group) return [];
		const network = normalizeNetwork(this.getCurrentNodeParameter('draftNetwork'));
		const profiles = profilesInDraftGroup(group.entries, group.groupId).filter((profile) =>
			!network || network === 'all' || normalizeNetwork(profile.network_type) === network,
		);
		return namedOptions(profiles, 'customer_profile_id', (profile) => {
			const name = displayText(profile.name) ?? displayText(profile.native_name);
			const type = normalizeNetwork(profile.network_type);
			return name && type ? `${name} (${networkName(type)})` : name;
		});
	},
	async getDraftTags(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const group = await selectedGroupMetadata(this, operationDefinitions.getTags.path);
		if (!group) return [];
		const tags = group.entries.map(record).filter((tag) =>
			tag.active !== false && tag.archived !== true
			&& (tag.any_group === true || groupsInclude(tag.groups, group.groupId)),
		);
		return namedOptions(tags, 'tag_id', (tag) => displayText(tag.text) ?? displayText(tag.name));
	},
};
