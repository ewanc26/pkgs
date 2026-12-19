import { describe, expect, it } from 'vitest';
import { createBatchStopGate } from './stop';

describe('batch stop gate', () => {
	it('stops between batches, not while a batch is in flight', () => {
		let stop = false;
		const gate = createBatchStopGate(() => stop);

		expect(gate.isCancelled()).toBe(false);
		gate.noteProgress({ message: '[1/2] Publishing batch (3 records)...' });
		stop = true;
		expect(gate.isCancelled()).toBe(false);

		gate.noteLog('success', 'Batch 1 -- 3 records written');
		expect(gate.isCancelled()).toBe(true);
	});

	it('reports cancellation immediately before the first batch starts', () => {
		let stop = true;
		const gate = createBatchStopGate(() => stop);
		expect(gate.isCancelled()).toBe(true);
	});

	it('clears the in-flight flag when a batch fails and ignores quota waits', () => {
		let stop = false;
		const gate = createBatchStopGate(() => stop);
		gate.noteProgress({ message: '[1/1] Publishing batch...' });
		stop = true;
		gate.noteProgress({ message: '[1/1] waiting for budget', waiting: { reason: 'quota' } });
		expect(gate.isCancelled()).toBe(false);
		gate.noteLog('error', 'Batch 1 failed: rate limit');
		expect(gate.isCancelled()).toBe(true);
	});

	it('does not treat non-batch progress as starting a batch', () => {
		let stop = false;
		const gate = createBatchStopGate(() => stop);
		gate.noteProgress({ message: 'Checking existing records' });
		stop = true;
		expect(gate.isCancelled()).toBe(true);
	});
});
