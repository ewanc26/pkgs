import { describe, expect, it } from 'vitest';
import { describeToolError } from './tool-error';

describe('describeToolError', () => {
	it('shows a file permission error as it is', () => {
		expect(describeToolError('could not save a.md: Permission denied', 'Bismuth').plain).toBe(
			'Bismuth could not finish: could not save a.md: Permission denied'
		);
	});

	it('is not fooled by a folder name', () => {
		expect(
			describeToolError('could not save /x/session-notes/a.md: Permission denied', 'Bismuth').plain
		).toMatch(/^Bismuth could not finish/);
	});

	it('recognises a wrapped network failure and a keychain failure', () => {
		const offline = new Error('Unexpected fetchHandler() error: Failed to fetch');
		expect(describeToolError(offline, 'Geode').plain).toMatch(/connection/);
		expect(describeToolError('could not read from the keychain: locked', 'Geode').plain).toMatch(
			/keychain/
		);
	});

	it('keeps the plain wording for account lookup and network failures', () => {
		expect(
			describeToolError(new Error('Could not find that account: 400'), 'Bismuth').plain
		).toMatch(/handle or DID/);
		expect(describeToolError(new TypeError('Failed to fetch'), 'Bismuth').plain).toMatch(
			/connection/
		);
	});
});
