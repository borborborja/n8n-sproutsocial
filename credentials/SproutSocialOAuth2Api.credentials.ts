import type { ICredentialType, INodeProperties } from 'n8n-workflow';

import {
	sproutApiDocs,
	sproutAuthorizationServer,
	sproutCredentialTest,
} from './SproutSocial.constants';

export class SproutSocialOAuth2Api implements ICredentialType {
	name = 'sproutSocialOAuth2Api';

	displayName = 'Sprout Social OAuth2 (User Authorization)';

	extends = ['oAuth2Api'];

	documentationUrl = sproutApiDocs;

	properties: INodeProperties[] = [
		{
			displayName: 'Create a user-based OAuth client in Sprout Social and add the OAuth Redirect URL shown in n8n to its allowed redirect URIs.',
			name: 'setupNotice',
			type: 'notice',
			default: '',
		},
		{
			displayName: 'Grant Type',
			name: 'grantType',
			type: 'hidden',
			default: 'authorizationCode',
		},
		{
			displayName: 'Authorization URL',
			name: 'authUrl',
			type: 'hidden',
			default: `${sproutAuthorizationServer}/v1/authorize`,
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
			default: 'openid organization_id',
		},
		{
			displayName: 'Auth URI Query Parameters',
			name: 'authQueryParameters',
			type: 'hidden',
			default: '',
		},
		{
			displayName: 'Authentication',
			name: 'authentication',
			type: 'hidden',
			default: 'body',
		},
	];

	test = sproutCredentialTest;
}
