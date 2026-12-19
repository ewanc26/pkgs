import { invoke } from '@tauri-apps/api/core';

/**
 * Small secrets such as OAuth sessions are split into chunks before being
 * stored in the OS keychain. Windows Credential Manager caps a generic
 * credential's blob at 2560 bytes, and an OAuth session (tokens plus a DPoP
 * key) is larger than that.
 */
const CHUNK_SIZE = 700;

export interface SecretBackend {
	get(key: string): Promise<string | null>;
	set(key: string, value: string): Promise<void>;
	del(key: string): Promise<void>;
}

interface ChunkMeta {
	generation: string;
	count: number;
}

function parseMeta(raw: string | null): ChunkMeta | null {
	if (!raw) return null;
	try {
		const value = JSON.parse(raw) as Partial<ChunkMeta>;
		if (
			typeof value.generation === 'string' &&
			typeof value.count === 'number' &&
			Number.isInteger(value.count) &&
			value.count >= 1
		) {
			return { generation: value.generation, count: value.count };
		}
	} catch {
		// fall through
	}
	throw new Error('The saved sign-in data in the keychain is unreadable. Sign in again.');
}

function newGeneration(): string {
	if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
		return crypto.randomUUID();
	}
	return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function metaKey(key: string): string {
	return `${key}:meta`;
}

function chunkKey(key: string, generation: string, index: number): string {
	return `${key}:${generation}:${index}`;
}

export interface ChunkedSecretStore {
	get(key: string): Promise<string | null>;
	set(key: string, value: string): Promise<void>;
	del(key: string): Promise<void>;
}

export function createChunkedSecretStore(backend: SecretBackend): ChunkedSecretStore {
	async function del(key: string): Promise<void> {
		let meta: ChunkMeta | null = null;
		try {
			meta = parseMeta(await backend.get(metaKey(key)));
		} catch {
			meta = null;
		}
		if (meta) {
			for (let i = 0; i < meta.count; i += 1) {
				try {
					await backend.del(chunkKey(key, meta.generation, i));
				} catch {
					// Best effort: the metadata is removed below either way.
				}
			}
		}
		await backend.del(metaKey(key));
	}

	return {
		async get(key) {
			const meta = parseMeta(await backend.get(metaKey(key)));
			if (!meta) return null;
			const parts: string[] = [];
			for (let i = 0; i < meta.count; i += 1) {
				const part = await backend.get(chunkKey(key, meta.generation, i));
				if (part === null) {
					throw new Error('The saved sign-in data in the keychain is incomplete. Sign in again.');
				}
				parts.push(part);
			}
			return parts.join('');
		},

		async set(key, value) {
			let previous: ChunkMeta | null = null;
			try {
				previous = parseMeta(await backend.get(metaKey(key)));
			} catch {
				previous = null;
			}
			const generation = newGeneration();
			const chunks: string[] = [];
			for (let i = 0; i < value.length; i += CHUNK_SIZE) {
				chunks.push(value.slice(i, i + CHUNK_SIZE));
			}
			if (chunks.length === 0) chunks.push('');
			for (let i = 0; i < chunks.length; i += 1) {
				await backend.set(chunkKey(key, generation, i), chunks[i]);
			}
			const meta: ChunkMeta = { generation, count: chunks.length };
			await backend.set(metaKey(key), JSON.stringify(meta));
			if (previous && previous.generation !== generation) {
				for (let i = 0; i < previous.count; i += 1) {
					try {
						await backend.del(chunkKey(key, previous.generation, i));
					} catch {
						// Old chunk cleanup is best effort.
					}
				}
			}
		},

		del
	};
}

const tauriBackend: SecretBackend = {
	get: (key) => invoke<string | null>('keychain_get', { account: key }),
	set: (key, value) => invoke<void>('keychain_set', { account: key, value }),
	del: (key) => invoke<void>('keychain_delete', { account: key })
};

/** Keychain-backed store for non-secret (but not plain-file) OAuth data. */
export const secretStore = createChunkedSecretStore(tauriBackend);
