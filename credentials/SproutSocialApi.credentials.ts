import type { IAuthenticateGeneric, ICredentialType, INodeProperties } from 'n8n-workflow';

import { sproutApiDocs, sproutCredentialTest } from './SproutSocial.constants';

export class SproutSocialApi implements ICredentialType {
	name = 'sproutSocialApi';

	displayName = 'Sprout Social API Token';

	documentationUrl = sproutApiDocs;

	properties: INodeProperties[] = [
		{
			displayName: 'API Token',
			name: 'apiToken',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'Token generated in Sprout Social under Settings > Global Features > API',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiToken}}',
			},
		},
	};

	test = sproutCredentialTest;
}
