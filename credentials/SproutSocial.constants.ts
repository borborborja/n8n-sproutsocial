import type { ICredentialTestRequest } from 'n8n-workflow';

export const sproutApiDocs = 'https://api.sproutsocial.com/docs/';
export const sproutApiBaseUrl = 'https://api.sproutsocial.com';
export const sproutAuthorizationServer =
	'https://identity.sproutsocial.com/oauth2/84e39c75-d770-45d9-90a9-7b79e3037d2c';

export const sproutCredentialTest: ICredentialTestRequest = {
	request: {
		baseURL: sproutApiBaseUrl,
		url: '/v1/metadata/client',
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
		},
	},
};
