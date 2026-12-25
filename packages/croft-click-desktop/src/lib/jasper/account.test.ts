import { afterEach, describe, expect, it, vi } from 'vitest';
import { compareWithAccount } from './account';

const item = (createdAt: string | null, isStory = false, hasVideo = false) => ({
	createdAt,
	isStory,
	hasVideo
});
const items = [
	item('a'),
	item('b'),
	item('a', true),
	item('s', true),
	item('c', false, true),
	item(null)
];

function stubRecords(byCollection: Record<string, string[]>) {
	vi.stubGlobal(
		'fetch',
		vi.fn(async (input: string) => {
			const collection = new URL(input).searchParams.get('collection')!;
			const records = (byCollection[collection] ?? []).map((createdAt) => ({
				uri: 'at://d/c/r',
				value: { createdAt }
			}));
			return Response.json({ records });
		})
	);
}

afterEach(() => vi.unstubAllGlobals());

describe('compareWithAccount', () => {
	it('leaves stories and videos out for Grain', async () => {
		stubRecords({ 'social.grain.photo': ['a'] });
		expect(await compareWithAccount(items, 'https://pds.example', 'did:plc:abc', 'grain')).toEqual({
			present: 1,
			absent: 1,
			unsupported: 3,
			undated: 1
		});
	});

	it('matches Spark stories against stories only', async () => {
		stubRecords({ 'so.sprk.feed.post': ['a'], 'so.sprk.story.post': ['s'] });
		expect(await compareWithAccount(items, 'https://pds.example', 'did:plc:abc', 'spark')).toEqual({
			present: 2,
			absent: 3,
			unsupported: 0,
			undated: 1
		});
	});

	it('does not report on a list it could not read', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('', { status: 500 }))
		);
		await expect(
			compareWithAccount(items, 'https://pds.example', 'did:plc:abc', 'grain')
		).rejects.toThrow('500');
	});

	it('cancels the reads when stopped', async () => {
		const controller = new AbortController();
		vi.stubGlobal(
			'fetch',
			vi.fn(
				(_: string, init?: RequestInit) =>
					new Promise((_resolve, reject) =>
						init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
					)
			)
		);
		const reading = compareWithAccount(
			items,
			'https://pds.example',
			'did:plc:abc',
			'grain',
			controller.signal
		);
		controller.abort();
		await expect(reading).rejects.toThrow();
		expect(fetch).toHaveBeenCalledTimes(1);
	});
});
