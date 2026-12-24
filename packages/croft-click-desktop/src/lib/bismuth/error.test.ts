import { describe, expect, it } from 'vitest';
import { describeBismuthError } from './error';

describe('describeBismuthError', () => {
	it('shows a file permission error as it is', () => {
		expect(describeBismuthError('could not save a.md: Permission denied').plain).toBe(
			'Bismuth could not finish: could not save a.md: Permission denied'
		);
	});

	it('keeps the plain wording for account lookup and network failures', () => {
		expect(describeBismuthError(new Error('Could not find that account: 400')).plain).toMatch(
			/handle or DID/
		);
		expect(describeBismuthError(new TypeError('Failed to fetch')).plain).toMatch(/connection/);
	});
});
