import { describe, expect, it } from 'vitest';
import { createChunkedSecretStore, type SecretBackend } from './storage';

class MemoryBackend implements SecretBackend {
	values = new Map<string, string>();
	async get(key: string): Promise<string | null> {
		return this.values.get(key) ?? null;
	}
	async set(key: string, value: string): Promise<void> {
		this.values.set(key, value);
	}
	async del(key: string): Promise<void> {
		this.values.delete(key);
	}
}

describe('chunked keychain storage', () => {
	it('round-trips values larger than a Windows credential slot', async () => {
		const backend = new MemoryBackend();
		const store = createChunkedSecretStore(backend);
		const value = 'x'.repeat(2000) + 'end';
		await store.set('oauth:session:did:plc:test', value);

		const chunks = [...backend.values.entries()].filter(([key]) => key.includes(':meta') === false);
		expect(chunks.length).toBeGreaterThan(2);
		for (const [, chunk] of chunks) {
			expect(chunk.length).toBeLessThanOrEqual(700);
		}
		expect(await store.get('oauth:session:did:plc:test')).toBe(value);
		expect(await store.get('missing')).toBeNull();
	});

	it('removes old chunks when a value is overwritten', async () => {
		const backend = new MemoryBackend();
		const store = createChunkedSecretStore(backend);
		await store.set('session', 'a'.repeat(2500));
		const keysAfterFirst = [...backend.values.keys()];
		await store.set('session', 'short');
		expect(await store.get('session')).toBe('short');
		const remaining = [...backend.values.keys()];
		expect(remaining.length).toBeLessThan(keysAfterFirst.length);
		expect(remaining.some((key) => key.endsWith(':meta'))).toBe(true);
	});

	it('deletes every chunk and the metadata entry', async () => {
		const backend = new MemoryBackend();
		const store = createChunkedSecretStore(backend);
		await store.set('session', 'b'.repeat(1800));
		await store.del('session');
		expect(backend.values.size).toBe(0);
		expect(await store.get('session')).toBeNull();
	});

	it('reports incomplete or unreadable data plainly', async () => {
		const backend = new MemoryBackend();
		const store = createChunkedSecretStore(backend);
		await store.set('session', 'c'.repeat(1500));
		const chunkKey = [...backend.values.keys()].find((key) => key.includes(':meta') === false)!;
		await backend.del(chunkKey);
		await expect(store.get('session')).rejects.toThrow(/incomplete/i);

		await backend.set('broken:meta', 'not json');
		await expect(store.get('broken')).rejects.toThrow(/unreadable/i);
	});
});
