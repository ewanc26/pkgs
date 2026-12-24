import { afterEach, describe, expect, it, vi } from 'vitest';
import { readPlays, summarise } from './listening';

const play = (trackName: string, playedTime?: string) => ({
	trackName,
	artists: [{ artistName: 'A' }],
	playedTime
});

/** A PDS with no CAR export, so plays come from listRecords, two pages deep. */
function stubPds() {
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.stubGlobal(
		'fetch',
		vi.fn(async (input: string | URL | Request) => {
			const url = new URL(String(input instanceof Request ? input.url : input));
			if (!url.pathname.endsWith('listRecords')) return new Response('', { status: 500 });
			const stable = url.searchParams.get('collection') === 'fm.teal.feed.play';
			const second = url.searchParams.get('cursor') === 'é2';
			const record = (rkey: string, value: unknown) => ({ uri: `at://d/c/${rkey}`, value });
			if (!stable) return Response.json({ records: [] });
			return Response.json(
				second
					? { records: [record('b', play('Early', '2025-01-01T10:00:00Z'))] }
					: {
							records: [
								record('a', play('Late', '2025-01-02T10:00:00Z')),
								record('c', play('Undated'))
							],
							cursor: 'é2'
						}
			);
		})
	);
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('readPlays', () => {
	it('follows every page and puts the plays in time order', async () => {
		stubPds();
		const plays = await readPlays(
			'https://pds.example',
			'did:plc:abc',
			() => {},
			new AbortController().signal
		);
		expect(plays?.map((entry) => entry.trackName)).toEqual(['Undated', 'Early', 'Late']);
		expect(summarise(plays!)).toMatchObject({
			plays: 2,
			artists: 1,
			first: '2025-01-01',
			last: '2025-01-02',
			daysListened: 2
		});
	});

	it('returns null when stopped', async () => {
		stubPds();
		const controller = new AbortController();
		controller.abort();
		expect(
			await readPlays('https://pds.example', 'did:plc:abc', () => {}, controller.signal)
		).toBeNull();
		expect(fetch).not.toHaveBeenCalled();
	});

	it('asks for nothing more once stopped part way', async () => {
		stubPds();
		const controller = new AbortController();
		const plays = await readPlays(
			'https://pds.example',
			'did:plc:abc',
			() => controller.abort(),
			controller.signal
		);
		expect(plays).toBeNull();
		const calls = vi.mocked(fetch).mock.calls.map(([input]) => String(input));
		expect(calls.some((url) => url.includes('cursor='))).toBe(false);
	});
});

describe('summarise', () => {
	it('counts a single day as a run of one', () => {
		const summary = summarise([
			{ trackName: 't', artists: [], playedTime: '2025-01-01T12:00:00Z' }
		]);
		expect(summary?.longestStreak).toBe(1);
	});

	it('has nothing to say about no plays', () => {
		expect(summarise([])).toBeNull();
	});
});
