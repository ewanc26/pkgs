import { describe, expect, it } from 'vitest';
import { importFingerprint } from './state';

const options = { reverseOrder: false, fresh: false, dryRun: false, rocksky: false };
const files = [
	{ name: 'StreamingHistory_music_0.json', size: 100, lastModified: 1 },
	{ name: 'StreamingHistory_music_1.json', size: 200, lastModified: 2 }
];

describe('import fingerprint', () => {
	it('is stable regardless of file order', () => {
		const a = importFingerprint('spotify', options, files);
		const b = importFingerprint('spotify', options, [...files].reverse());
		expect(a).toBe(b);
		expect(a.startsWith('2-')).toBe(true);
	});

	it('changes with options, source or file metadata', () => {
		const base = importFingerprint('spotify', options, files);
		expect(importFingerprint('spotify', { ...options, reverseOrder: true }, files)).not.toBe(base);
		expect(importFingerprint('spotify', { ...options, fresh: true }, files)).not.toBe(base);
		expect(importFingerprint('spotify', { ...options, rocksky: true }, files)).not.toBe(base);
		expect(importFingerprint('lastfm', options, files)).not.toBe(base);
		expect(importFingerprint('spotify', options, [{ ...files[0], size: 101 }, files[1]])).not.toBe(
			base
		);
	});
});
