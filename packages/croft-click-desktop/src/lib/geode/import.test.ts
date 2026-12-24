import { describe, expect, it } from 'vitest';
import type { AtprotoSession, EmojiArchive } from '@ewanc26/geode';
import { importEmoji } from './import';

const emoji = (name: string) => ({
	path: `${name}.png`,
	name,
	mimeType: 'image/png' as const,
	bytes: new Uint8Array([1]),
	cid: `bafkrei${name}`
});

const archive: EmojiArchive = { emojis: [emoji('one'), emoji('two')], skipped: [], renamed: [] };

const callbacks = {
	onLog: () => {},
	onProgress: () => {},
	onWait: () => {},
	isCancelled: () => false,
	retryNow: () => false
};

/** Lists and writes records, but refuses uploads with the given status. */
function session(uploadStatus: number) {
	const uploads: string[] = [];
	const fake: AtprotoSession = {
		did: 'did:plc:abc',
		fetchHandler: async (path) => {
			if (path.includes('uploadBlob')) {
				uploads.push(path);
				return new Response('{}', { status: uploadStatus });
			}
			const body = path.includes('listRecords')
				? { records: [] }
				: {
						uri: 'at://did:plc:abc/blue.moji.collection.item/r',
						cid: 'bafyreidfayvfuwqa7qlnopdjiqrxzs6blmoeu4rujcjtnci5beludirz2a'
					};
			return Response.json(body);
		}
	};
	return { fake, uploads };
}

const options = { packName: 'Pack', description: '', overwrite: false };

describe('importEmoji', () => {
	it('stops at the first upload the sign-in is refused for', async () => {
		const { fake, uploads } = session(401);
		const outcome = await importEmoji(fake, archive, options, callbacks);
		expect(outcome.signInLost).toBe(true);
		expect(uploads).toHaveLength(1);
		expect(outcome.created).toBe(0);
	});

	it('writes nothing when stopped while still reading the account', async () => {
		const { fake } = session(200);
		const writes: string[] = [];
		const watching: AtprotoSession = {
			did: fake.did,
			fetchHandler: (path, init) => {
				if (!path.includes('listRecords')) writes.push(path);
				return fake.fetchHandler(path, init);
			}
		};
		const outcome = await importEmoji(watching, archive, options, {
			...callbacks,
			isCancelled: () => true
		});
		expect(outcome.cancelled).toBe(true);
		expect(writes).toEqual([]);
	});

	it('reports a stop during a rate-limit wait as stopped', async () => {
		let limited = false;
		const fake: AtprotoSession = {
			did: 'did:plc:abc',
			fetchHandler: async () => {
				limited = true;
				return Response.json(
					{ error: 'RateLimitExceeded' },
					{ status: 429, headers: { 'retry-after': '3600' } }
				);
			}
		};
		const outcome = await importEmoji(fake, archive, options, {
			...callbacks,
			isCancelled: () => limited
		});
		expect(outcome.cancelled).toBe(true);
	});

	it('reports a stop during the pack write as stopped', async () => {
		let limited = false;
		const fake: AtprotoSession = {
			did: 'did:plc:abc',
			fetchHandler: async (path) => {
				if (path.includes('listRecords')) return Response.json({ records: [] });
				limited = true;
				return Response.json(
					{ error: 'RateLimitExceeded' },
					{ status: 429, headers: { 'retry-after': '3600' } }
				);
			}
		};
		const outcome = await importEmoji(fake, archive, options, {
			...callbacks,
			isCancelled: () => limited
		});
		expect(outcome.cancelled).toBe(true);
		expect(outcome.created).toBe(0);
	});

	it('carries on past a failure that is not the sign-in', async () => {
		const { fake, uploads } = session(400);
		const outcome = await importEmoji(fake, archive, options, callbacks);
		expect(outcome.signInLost).toBe(false);
		expect(uploads).toHaveLength(2);
		expect(outcome.failed.map((entry) => entry.name)).toEqual(['one', 'two']);
	});
});
