import { afterEach, describe, expect, it, vi } from 'vitest';
import { markdownFileName } from './filename';
import { convertPublication, listPublications } from './publication';

const DID = 'did:plc:abc';
const PUB = `at://${DID}/site.standard.publication/pub1`;

function stubRecords(records: { rkey: string; value: Record<string, unknown> }[]) {
	const fetch = vi.fn(async () =>
		Response.json({
			records: records.map(({ rkey, value }) => ({
				uri: `at://${DID}/x/${rkey}`,
				cid: 'c',
				value
			}))
		})
	);
	vi.stubGlobal('fetch', fetch);
	return fetch;
}

const doc = (title: string, extra: Record<string, unknown> = {}) => ({
	$type: 'site.standard.document',
	title,
	site: PUB,
	publishedAt: '2026-01-01T00:00:00Z',
	textContent: 'body',
	...extra
});

afterEach(() => vi.unstubAllGlobals());

describe('listPublications', () => {
	it('falls back to the record key when a publication has no name', async () => {
		stubRecords([{ rkey: 'pub1', value: {} }]);
		expect(await listPublications('https://pds.example', DID)).toEqual([
			{ uri: `at://${DID}/x/pub1`, name: 'pub1', url: '' }
		]);
	});
});

describe('convertPublication', () => {
	it('keeps only that publication and reports a document that cannot be converted', async () => {
		stubRecords([
			{ rkey: 'a', value: doc('Good') },
			{ rkey: 'b', value: doc('Elsewhere', { site: 'https://example.com' }) },
			{ rkey: 'c', value: doc('Broken', { content: { $type: 'pub.leaflet.content' } }) }
		]);
		const result = await convertPublication('https://pds.example', DID, PUB, false);
		expect(result.converted).toEqual([
			{ fileName: 'a.md', title: 'Good', markdown: 'body', warning: undefined }
		]);
		expect(result.failed.map((entry) => entry.title)).toEqual(['Broken']);
	});
});

describe('duplicate names', () => {
	it('numbers documents whose keys give the same file name', async () => {
		stubRecords([
			{ rkey: 'a:b', value: doc('One') },
			{ rkey: 'a_b', value: doc('Two') },
			{ rkey: 'A_B', value: doc('Three') }
		]);
		const result = await convertPublication('https://pds.example', DID, PUB, false);
		expect(result.converted.map((entry) => entry.fileName)).toEqual([
			'a_b.md',
			'a_b-2.md',
			'A_B-3.md'
		]);
	});
});

describe('markdownFileName', () => {
	it('keeps a record key that is already safe', () => {
		expect(markdownFileName('3mfyq5mpohw25')).toBe('3mfyq5mpohw25.md');
	});

	it('removes separators and avoids hidden and reserved names', () => {
		expect(markdownFileName('a:b/c\\d')).toBe('a_b_c_d.md');
		expect(markdownFileName('..')).toBe('_...md');
		expect(markdownFileName('CON')).toBe('_CON.md');
	});
});
