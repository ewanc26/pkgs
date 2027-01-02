// Serves https://croft.click/client-metadata.json, the AT Protocol
// OAuth client metadata for the croft.click tools. The document itself
// lives in ../../static/client-metadata.json so there is one source;
// this Worker is routed only on that path and passes anything else
// through to the croft-click site.
import metadata from '../../static/client-metadata.json';

const BODY = JSON.stringify(metadata);

export default {
	async fetch(request) {
		const url = new URL(request.url);
		if (url.pathname === '/client-metadata.json') {
			return new Response(BODY, {
				headers: {
					'content-type': 'application/json',
					'cache-control': 'public, max-age=300',
					'access-control-allow-origin': '*'
				}
			});
		}
		return fetch(request);
	}
};
