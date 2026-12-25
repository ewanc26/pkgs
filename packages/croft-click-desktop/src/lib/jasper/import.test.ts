import { beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@atproto/lex';
import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import {
	countProgress,
	importExport,
	recheckAll,
	savedProgress,
	type ImportCallbacks
} from './import';

const stored = new Map<string, string>();
Object.assign(globalThis, {
	window: globalThis,
	localStorage: {
		getItem: (key: string) => stored.get(key) ?? null,
		setItem: (key: string, value: string) => void stored.set(key, value),
		removeItem: (key: string) => void stored.delete(key)
	},
	Image: class {
		naturalWidth = 2;
		naturalHeight = 2;
		onload?: () => void;
		set src(_: string) {
			queueMicrotask(() => this.onload?.());
		}
	}
});
beforeEach(() => stored.clear());

const DID = 'did:plc:abcdefghijklmnopqrstuvwx';
const CID = 'bafyreidfayvfuwqa7qlnopdjiqrxzs6blmoeu4rujcjtnci5beludirz2a';
const BLOB_CID = 'bafkreidgvpkjawlxz6sffxzwgooowe5yt7i6wsyg236mfoks77nywkptdq';

function account({ signedOutAfter = Infinity } = {}) {
	const commits: unknown[] = [];
	let writes = 0;
	const client = new Client({
		did: DID,
		async fetchHandler(path: string) {
			if (path.includes('listRecords')) return Response.json({ records: [] });
			if (++writes > signedOutAfter)
				return Response.json({ error: 'AuthMissing', message: 'gone' }, { status: 401 });
			if (path.includes('uploadBlob'))
				return Response.json({
					blob: { $type: 'blob', ref: { $link: BLOB_CID }, mimeType: 'image/jpeg', size: 3 }
				});
			commits.push(path);
			return Response.json({ results: [], uri: `at://${DID}/a.b.c/d`, cid: CID });
		}
	});
	return { client, commits };
}

async function exportOf(count: number): Promise<File> {
	const writer = new ZipWriter(new BlobWriter());
	const posts = Array.from({ length: count }, (_, i) => ({
		creation_timestamp: 1_735_900_000 + i,
		title: `post ${i}`,
		media: [{ uri: `${i}.jpg`, creation_timestamp: 1_735_900_000 + i }]
	}));
	await writer.add('posts_1.json', new TextReader(JSON.stringify(posts)));
	for (let i = 0; i < count; i++) await writer.add(`${i}.jpg`, new TextReader('jpg'));
	return new File([await writer.close()], 'export.zip', { lastModified: 1 });
}

const callbacks: ImportCallbacks = {
	onLog: () => {},
	onProgress: () => {},
	onWait: () => {},
	isCancelled: () => false,
	retryNow: () => false
};

describe('importExport', () => {
	it('imports and saves progress for this account and file only', async () => {
		const { client } = account();
		const file = await exportOf(2);
		const outcome = await importExport(client, file, callbacks);
		expect(outcome).toMatchObject({ imported: 2, failed: 0, sessionError: null });
		expect(savedProgress(file, DID)?.importedTimestamps).toHaveLength(2);
		expect(countProgress(savedProgress(file, DID)!)).toEqual({ done: 2, left: 0 });
		expect(savedProgress(file, 'did:plc:other')).toBeNull();
		expect(savedProgress(new File(['x'], 'other.zip'), DID)).toBeNull();
	});

	it("checks every post again when asked, keeping the day's count", async () => {
		const { client } = account();
		const file = await exportOf(2);
		await importExport(client, file, callbacks);
		recheckAll();
		const saved = savedProgress(file, DID)!;
		expect(countProgress(saved)).toEqual({ done: 0, left: 2 });
		expect(saved.dailyImported).toBe(2);
	});

	it('ends the run when the sign-in is refused', async () => {
		// One upload and one commit for the first post, then signed out.
		const { client, commits } = account({ signedOutAfter: 2 });
		const file = await exportOf(3);
		const outcome = await importExport(client, file, callbacks);
		expect(outcome.sessionError).toBeTruthy();
		expect(outcome).toMatchObject({ imported: 1, failed: 0 });
		expect(commits).toHaveLength(1);
		expect(savedProgress(file, DID)?.failedTimestamps).toEqual([]);
	});
});
