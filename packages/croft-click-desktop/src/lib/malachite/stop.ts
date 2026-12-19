/**
 * Stop gate for Malachite imports.
 *
 * Clicking Stop should finish the batch currently being written and then
 * stop cleanly. The core publisher checks `isCancelled` before starting each
 * batch and aborts an in-flight batch when it returns true, so this gate
 * only reports cancellation between batches: while a batch is in flight it
 * keeps returning false.
 *
 * Publisher progress messages start with "[" before the first write of a
 * batch (see publisher.ts), and the batch closes with a "Batch N --" success
 * log or a "Batch N failed" error log.
 */
export interface StopGateProgress {
	message?: string;
	waiting?: unknown;
}

export interface BatchStopGate {
	/** Pass to publishRecords as isCancelled. */
	isCancelled(): boolean;
	noteProgress(progress: StopGateProgress): void;
	noteLog(level: string, message: string): void;
}

export function createBatchStopGate(shouldStop: () => boolean): BatchStopGate {
	let batchInFlight = false;

	return {
		isCancelled() {
			return shouldStop() && !batchInFlight;
		},

		noteProgress(progress) {
			if (
				progress.waiting == null &&
				typeof progress.message === 'string' &&
				progress.message.startsWith('[')
			) {
				batchInFlight = true;
			}
		},

		noteLog(_level, message) {
			if (/^Batch \d+ (?:--|failed\b)/.test(message)) {
				batchInFlight = false;
			}
		}
	};
}
