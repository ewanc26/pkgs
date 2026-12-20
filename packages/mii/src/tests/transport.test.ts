import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTransport, publish, setCurrent, list, type MiiSession } from '../index.js';
import { randomMii, rng } from './random.js';

interface Seen {
	path: string;
	method: string;
	body?: unknown;
	headers: Record<string, string>;
}

/** A stub session: records each request the real lex Client makes and answers with canned JSON. */
function stubSession(answers: (path: string, body?: any) => unknown): { session: MiiSession; seen: Seen[] } {
	const seen: Seen[] = [];
	const session = {
		did: 'did:plc:testtesttesttesttesttest' as const,
		async fetchHandler(path: string, init?: RequestInit) {
			const headers: Record<string, string> = {};
			new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
			let body: unknown;
			if (typeof init?.body === 'string') body = JSON.parse(init.body);
			else if (init?.body) body = init.body;
			seen.push({ path, method: init?.method ?? 'GET', body, headers });
			const json = answers(path, body);
			return new Response(JSON.stringify(json), { status: 200, headers: { 'content-type': 'application/json' } });
		}
	};
	return { session: session as unknown as MiiSession, seen };
}

const did = 'did:plc:testtesttesttesttesttest';
const blob = { $type: 'blob', ref: { $link: 'bafkreiaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, mimeType: 'image/png', size: 3 };

test('createTransport sends the right XRPC requests through the real lex client', async () => {
	const { session, seen } = stubSession((path, body) => {
		if (path.includes('uploadBlob')) return { blob };
		if (path.includes('listRecords')) return { records: [] };
		return { uri: `at://${did}/${body.collection}/${body.rkey}`, cid: 'bafyreiaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' };
	});
	const t = createTransport(session);
	assert.deepEqual(await list(t), []);
	assert.match(seen[0].path, /^\/xrpc\/com\.atproto\.repo\.listRecords\?/);
	assert.equal(seen[0].method, 'GET');
	assert.match(seen[0].path, /collection=click\.croft\.mii\.character/);

	const mii = { ...randomMii('wiiu', rng(1)), identity: { creatorMac: new Uint8Array([1, 2, 3, 4, 5, 6]) } };
	const out = await publish(t, mii, { includeIdentity: true, renderImage: { bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/png' } });
	const upload = seen.find((s) => s.path.includes('uploadBlob'))!;
	assert.equal(upload.method, 'POST');
	assert.equal(upload.headers['content-type'], 'image/png');
	const put = seen.find((s) => s.path.includes('putRecord'))!;
	assert.equal(put.method, 'POST');
	const body = put.body as Record<string, any>;
	assert.equal(body.repo, did);
	assert.equal(body.collection, 'click.croft.mii.character');
	assert.equal(body.rkey, out.rkey);
	assert.deepEqual(body.record.identity.creatorMac, { $bytes: 'AQIDBAUG' }, 'bytes travel in the JSON $bytes form');
	assert.equal(body.record.render.mimeType, 'image/png');

	await setCurrent(t, out);
	const cur = seen.filter((s) => s.path.includes('putRecord')).at(-1)!.body as Record<string, any>;
	assert.equal(cur.collection, 'click.croft.mii.current');
	assert.equal(cur.rkey, 'self');
	assert.equal(cur.record.character.uri, out.uri);
});
