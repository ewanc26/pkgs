// Legacy <slug>.croft.click hosts redirect to croft.click/<slug>,
// matching the permanent redirects the Vercel projects used to serve.
const SLUGS = new Set([
	'jasper',
	'opal',
	'geode',
	'tourmaline',
	'bismuth',
	'rock-tumbl',
	'malachite',
	'mii'
]);

export default {
	async fetch(request) {
		const url = new URL(request.url);
		const slug = url.hostname.split('.')[0];
		if (!SLUGS.has(slug)) return new Response('Not found', { status: 404 });
		const path = url.pathname === '/' ? '' : url.pathname;
		const target = `https://croft.click/${slug}${path}${url.search}`;
		return Response.redirect(target, 308);
	}
};
