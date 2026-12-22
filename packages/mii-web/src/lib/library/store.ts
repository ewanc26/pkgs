import { readArchive, type Archive } from '@ewanc26/mii/render';

/**
 * Where the user's face library (their own FFLResHigh.dat) is kept: in this
 * browser only. Nothing here talks to a server or to a PDS.
 */
export interface ByteStore {
	load(): Promise<Uint8Array | undefined>;
	save(bytes: Uint8Array): Promise<void>;
	clear(): Promise<void>;
}

/** A store in memory, for tests and for browsers with IndexedDB disabled. */
export function memoryStore(): ByteStore {
	let held: Uint8Array | undefined;
	return {
		load: async () => held,
		save: async (bytes) => {
			held = bytes;
		},
		clear: async () => {
			held = undefined;
		}
	};
}

const request = <T>(r: IDBRequest<T>): Promise<T> =>
	new Promise((resolve, reject) => {
		r.onsuccess = () => resolve(r.result);
		r.onerror = () => reject(r.error);
	});

/** IndexedDB on the user's machine. Throws on use if the browser refuses storage. */
export function indexedDbStore(factory: IDBFactory, database = 'mii-web', key = 'face-library'): ByteStore {
	const open = (): Promise<IDBDatabase> =>
		new Promise((resolve, reject) => {
			const r = factory.open(database, 1);
			r.onupgradeneeded = () => r.result.createObjectStore('files');
			r.onsuccess = () => resolve(r.result);
			r.onerror = () => reject(r.error);
		});
	const run = async <T>(mode: IDBTransactionMode, use: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
		const db = await open();
		try {
			return await request(use(db.transaction('files', mode).objectStore('files')));
		} finally {
			db.close();
		}
	};
	return {
		load: async () => {
			const value = await run('readonly', (s) => s.get(key));
			return value instanceof Uint8Array ? value : undefined;
		},
		save: async (bytes) => {
			await run('readwrite', (s) => s.put(bytes, key));
		},
		clear: async () => {
			await run('readwrite', (s) => s.delete(key));
		}
	};
}

export interface ArchiveSummary {
	archive: Archive;
	size: number;
	textures: number;
	shapes: number;
}

export type Inspected = { ok: true; value: ArchiveSummary } | { ok: false; error: string };

/** Checks that bytes are a face library we can read, and counts what it holds. */
export function inspectArchive(bytes: Uint8Array): Inspected {
	const r = readArchive(bytes);
	if (!r.ok) return { ok: false, error: r.error };
	const present = (records: { compressedSize: number }[]) => records.filter((x) => x.compressedSize > 0).length;
	return { ok: true, value: { archive: r.archive, size: bytes.length, textures: present(r.archive.textures), shapes: present(r.archive.shapes) } };
}
