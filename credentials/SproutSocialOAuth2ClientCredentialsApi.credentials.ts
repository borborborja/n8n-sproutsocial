import type { ICredentialType, INodeProperties } from 'n8n-workflow';

import {
	sproutApiDocs,
	sproutAuthorizationServer,
	sproutCredentialTest,
} from './SproutSocial.constants';

export class SproutSocialOAuth2ClientCredentialsApi implements ICredentialType {
	name = 'sproutSocialOAuth2ClientCredentialsApi';

	displayName = 'Sprout Social OAuth2 (Client Credentials)';

	extends = ['oAuth2Api'];

	documentationUrl = sproutApiDocs;

	properties: INodeProperties[] = [
		{
			displayName: 'Create a machine-to-machine OAuth client in Sprout Social and copy its client ID and secret.',
			name: 'setupNotice',
			type: 'notice',
			default: '',
		},
		{
			displayName: 'Grant Type',
			name: 'grantType',
			type: 'hidden',
			default: 'clientCredentials',
		},
		{
			displayName: 'Access Token URL',
			name: 'accessTokenUrl',
			type: 'hidden',
			default: `${sproutAuthorizationServer}/v1/token`,
		},
		{
			displayName: 'Scope',
			name: 'scope',
			type: 'hidden',
			default: 'organization_id',
		},
		{
			displayName: 'Authentication',
			name: 'authentication',
			type: 'hidden',
			default: 'body',
		},
		{
			displayName: 'Send Additional Body Properties',
			name: 'sendAdditionalBodyProperties',
			type: 'hidden',
			default: false,
		},
	];

	test = sproutCredentialTest;
}
