import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamScrobbleBatch } from '../../../../tourmaline/src/lib/server/scrobbles';
import { readPlays, summarise, untilStopped } from './listening';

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
	vi.useRealTimers();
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

describe('a page that fails', () => {
	/** No CAR export; `listRecords` answers from `replies`, then with no records. */
	function stubReplies(...replies: (Response | Error)[]) {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: string | URL | Request) => {
				if (!String(input).includes('listRecords')) return new Response('', { status: 500 });
				const reply = replies.shift() ?? Response.json({ records: [] });
				if (reply instanceof Error) throw reply;
				return reply;
			})
		);
	}
	const read = (signal = new AbortController().signal, onWait?: (seconds: number) => void) =>
		readPlays('https://pds.example', 'did:plc:abc', () => {}, signal, {
			onWait,
			retryBaseMs: 1
		});
	const busy = (status: number, headers?: Record<string, string>) =>
		new Response('', { status, headers });

	it('is tried again after a rate limit, server fault or dropped connection', async () => {
		stubReplies(busy(429), busy(503), new TypeError('network'));
		expect(await read()).toEqual([]);
	});

	it('is given up on after five retries', async () => {
		stubReplies(...Array.from({ length: 6 }, () => busy(429)));
		await expect(read()).rejects.toThrow('listRecords failed: 429');
		expect(vi.mocked(fetch)).toHaveBeenCalledTimes(7);
	});

	it('is not tried again when the request was refused', async () => {
		stubReplies(busy(400));
		await expect(read()).rejects.toThrow('listRecords failed: 400');
		expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2);
	});

	it('is not waited for when the server asks for over five minutes', async () => {
		stubReplies(busy(429, { 'retry-after': '3600' }));
		await expect(read()).rejects.toThrow('429');
	});

	it('waits as told on a rate limit, and longer when not told', async () => {
		stubReplies(busy(429, { 'retry-after': '0.004' }), busy(429));
		const waits: [number, string][] = [];
		await readPlays('https://pds.example', 'did:plc:abc', () => {}, new AbortController().signal, {
			onWait: (seconds, reason) => waits.push([seconds, reason]),
			retryBaseMs: 2000 / 1000
		});
		expect(waits).toEqual([
			[1, 'limit'],
			[0, 'limit'],
			[1, 'limit'],
			[0, 'limit']
		]);
		expect(vi.mocked(console.warn)).toHaveBeenCalled();
	});

	it('still backs off when the server keeps asking for a very short wait', async () => {
		stubReplies(...[1, 2, 3].map(() => busy(429, { 'retry-after': '0.001' })));
		const waits: number[] = [];
		vi.useFakeTimers();
		const result = readPlays(
			'https://pds.example',
			'did:plc:abc',
			() => {},
			new AbortController().signal,
			{
				onWait: (seconds) => seconds && waits.push(seconds),
				retryBaseMs: 2000
			}
		);
		await vi.advanceTimersByTimeAsync(20_000);
		await result;
		expect(waits).toEqual([2, 4, 8]);
	});

	it('ignores a rate limit reset sent with a server fault', async () => {
		const reset = String(Math.ceil(Date.now() / 1000) + 3600);
		stubReplies(busy(502, { 'ratelimit-reset': reset }));
		expect(await read()).toEqual([]);
	});

	it('is not retried unless retries are asked for', async () => {
		stubReplies(busy(429));
		const events = streamScrobbleBatch('https://pds.example', 'did:plc:abc');
		await expect(events.next()).rejects.toThrow('429');
	});

	it('is tried again after 55 seconds without an answer', async () => {
		vi.useFakeTimers();
		stubReplies();
		let asked = 0;
		vi.mocked(fetch).mockImplementation((input, init) => {
			if (!String(input).includes('listRecords')) {
				return Promise.resolve(new Response('', { status: 500 }));
			}
			if (asked++) return Promise.resolve(Response.json({ records: [] }));
			// Rejects as some webviews do, ignoring the reason given.
			return new Promise((_, reject) =>
				init?.signal?.addEventListener('abort', () =>
					reject(new DOMException('aborted', 'AbortError'))
				)
			);
		});
		const result = read();
		await vi.advanceTimersByTimeAsync(56_000);
		expect(await result).toEqual([]);
		expect(asked).toBe(3);
	});

	it('can be stopped during the wait', async () => {
		stubReplies(busy(429, { 'retry-after': '200' }));
		const controller = new AbortController();
		expect(await read(controller.signal, () => controller.abort())).toBeNull();
	});
});

describe('a stalled export', () => {
	it('falls back to paging once nothing has arrived for 55 seconds', async () => {
		vi.useFakeTimers();
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		vi.stubGlobal(
			'fetch',
			vi.fn((input: string | URL | Request, init?: RequestInit) =>
				String(input).includes('listRecords')
					? Promise.resolve(Response.json({ records: [] }))
					: new Promise<Response>((_, reject) =>
							init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
						)
			)
		);
		const result = readPlays(
			'https://pds.example',
			'did:plc:abc',
			() => {},
			new AbortController().signal
		);
		await vi.advanceTimersByTimeAsync(55_000);
		expect(await result).toEqual([]);
	});
});

describe('untilStopped', () => {
	it('stops waiting for a lookup that never answers', async () => {
		const controller = new AbortController();
		const waiting = untilStopped(new Promise(() => {}), controller.signal);
		controller.abort();
		await expect(waiting).rejects.toThrow();
	});
});
