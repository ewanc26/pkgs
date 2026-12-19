import type { Client } from '@atproto/lex';
import { com } from '@bsky/sdk/lexicons';
import {
	canWriteRocksky,
	clearExistingRecordsCache,
	deduplicateInputRecords,
	fetchExistingRecords,
	fetchRockskyScrobbles,
	filterNewRecords,
	parseLastFmCsvContent,
	parseSpotifyJsonContent,
	convertToPlayRecord,
	convertSpotifyToPlayRecord,
	planRockskyCrossPost,
	publishRecords,
	sortRecords,
	ROCKSKY_PUBLISH_TARGET,
	type ExistingRecord,
	type LastFmCsvRecord,
	type LogEntry,
	type PermitWaitInfo,
	type PlayRecord,
	type PublishProgress,
	type PublishResult,
	type SpotifyRecord
} from '@ewanc26/croft-click-core';
import { DESKTOP_CLIENT_AGENT } from '../config/tools';
import type { MalachiteSource } from '../files/read';
import { createBatchStopGate } from './stop';

export interface MalachiteImportOptions {
	dryRun: boolean;
	reverseOrder: boolean;
	fresh: boolean;
	rocksky: boolean;
	dangerZone: boolean;
}

export interface MalachiteImportResult {
	successCount: number;
	errorCount: number;
	cancelled: boolean;
	/** Number of input plays that were already in Teal and skipped. */
	skippedExisting: number;
	/** Number of exact duplicate plays removed from the input. */
	inputDuplicates: number;
	/** New records queued for Teal. */
	queuedRecords: number;
	rockskySuccessCount: number;
	rockskyErrorCount: number;
}

export interface MalachiteImportCallbacks {
	onLog: (level: LogEntry['level'], message: string) => void;
	onProgress: (progress: PublishProgress) => void;
	onWaiting: (waiting: PermitWaitInfo | null) => void;
	/** Polled by the user's Stop button. */
	isCancelled: () => boolean;
	retryNow: () => boolean;
}

async function loadInputRecords(source: MalachiteSource, files: File[]): Promise<PlayRecord[]> {
	if (source === 'lastfm') {
		const file = files[0];
		if (!file) throw new Error('No Last.fm CSV export selected.');
		const raw = parseLastFmCsvContent(await file.text());
		return raw.map((record: LastFmCsvRecord) => convertToPlayRecord(record, DESKTOP_CLIENT_AGENT));
	}

	const all: SpotifyRecord[] = [];
	for (const file of files) {
		const parsed = JSON.parse(await file.text()) as unknown;
		if (!Array.isArray(parsed)) {
			throw new Error(`${file.name} is not a valid Spotify streaming history export.`);
		}
		all.push(...(parsed as SpotifyRecord[]));
	}
	const raw = parseSpotifyJsonContent(all);
	return raw
		.map((record) => convertSpotifyToPlayRecord(record, DESKTOP_CLIENT_AGENT))
		.filter((record): record is PlayRecord => record !== null);
}

async function crossPostToRocksky(
	client: Client,
	plays: PlayRecord[],
	options: MalachiteImportOptions,
	callbacks: MalachiteImportCallbacks,
	signal: AbortSignal,
	stopGate: ReturnType<typeof createBatchStopGate>
): Promise<{ successCount: number; errorCount: number; cancelled: boolean }> {
	const { onLog, onWaiting } = callbacks;

	onLog('section', 'Rocksky');
	onLog('info', 'Fetching existing Rocksky scrobbles...');
	let existing: Awaited<ReturnType<typeof fetchRockskyScrobbles>>;
	try {
		existing = await fetchRockskyScrobbles(client, signal);
	} catch (error) {
		if (signal.aborted) return { successCount: 0, errorCount: 0, cancelled: true };
		onLog(
			'warn',
			`Could not read Rocksky scrobbles: ${error instanceof Error ? error.message : String(error)}`
		);
		onLog(
			'warn',
			'Skipping the Rocksky cross-post: writing without checking would duplicate plays Rocksky already has.'
		);
		return { successCount: 0, errorCount: 0, cancelled: false };
	}

	const plan = planRockskyCrossPost(plays, existing);
	onLog('info', `${plan.alreadyInRocksky.toLocaleString()} play(s) already in Rocksky`);
	if (plan.duplicates > 0)
		onLog('info', `${plan.duplicates.toLocaleString()} near-duplicate play(s) folded together`);
	if (plan.incomplete > 0)
		onLog(
			'warn',
			`${plan.incomplete.toLocaleString()} play(s) skipped: no artist, title or valid time`
		);
	if (plan.toPublish.length === 0) {
		onLog('success', 'Rocksky already has every play.');
		return { successCount: 0, errorCount: 0, cancelled: false };
	}

	onLog('info', `${plan.toPublish.length.toLocaleString()} play(s) to cross-post`);
	let lastProgress: PublishProgress | null = null;
	const result = await publishRecords(
		client,
		plan.toPublish,
		options.dryRun,
		{
			onProgress: (progress) => {
				lastProgress = progress;
				stopGate.noteProgress(progress);
				onWaiting(progress.waiting ?? null);
			},
			onLog: (level, message) => {
				stopGate.noteLog(level, message);
				onLog(level as LogEntry['level'], message);
			},
			isCancelled: stopGate.isCancelled,
			retryNow: callbacks.retryNow
		},
		'rocksky',
		options.dangerZone,
		false,
		ROCKSKY_PUBLISH_TARGET
	);
	if (!options.dryRun && !result.cancelled) {
		onLog('success', `Cross-posted ${result.successCount.toLocaleString()} scrobble(s) to Rocksky`);
		if (result.errorCount > 0) {
			onLog(
				'warn',
				`${result.errorCount.toLocaleString()} Rocksky scrobble(s) failed. Turn on the Rocksky cross-post and run again to retry them.`
			);
		}
	}
	void lastProgress;
	return {
		successCount: result.successCount,
		errorCount: result.errorCount,
		cancelled: result.cancelled
	};
}

export async function runMalachiteImport(
	client: Client,
	source: MalachiteSource,
	files: File[],
	options: MalachiteImportOptions,
	callbacks: MalachiteImportCallbacks
): Promise<MalachiteImportResult> {
	const { onLog, onProgress, onWaiting } = callbacks;
	const stopGate = createBatchStopGate(callbacks.isCancelled);
	const abort = new AbortController();
	const poll = setInterval(() => {
		if (callbacks.isCancelled()) abort.abort();
	}, 50);
	const signal = abort.signal;

	const cancelledResult = (
		partial: Partial<MalachiteImportResult> = {}
	): MalachiteImportResult => ({
		successCount: 0,
		errorCount: 0,
		cancelled: true,
		skippedExisting: 0,
		inputDuplicates: 0,
		queuedRecords: 0,
		rockskySuccessCount: 0,
		rockskyErrorCount: 0,
		...partial
	});

	const run = async (): Promise<MalachiteImportResult> => {
		if (options.rocksky && !(await canWriteRocksky(client))) {
			const message =
				'This sign-in does not allow writing Rocksky scrobbles yet. Sign out and sign in again to grant it.';
			if (!options.dryRun) throw new Error(message);
			onLog('warn', message);
		}

		if (callbacks.isCancelled()) return cancelledResult();

		onLog('section', 'Loading records');
		const inputRecords = await loadInputRecords(source, files);
		onLog(
			'success',
			source === 'lastfm'
				? `Loaded ${inputRecords.length.toLocaleString()} Last.fm record(s)`
				: `Loaded ${inputRecords.length.toLocaleString()} Spotify record(s)`
		);
		if (inputRecords.length === 0) {
			throw new Error('That export does not contain any plays.');
		}

		const { unique, duplicates: inputDuplicates } = deduplicateInputRecords(inputRecords);
		let records = unique;
		if (inputDuplicates > 0)
			onLog('warn', `Removed ${inputDuplicates.toLocaleString()} duplicate(s) from input`);

		if (callbacks.isCancelled()) return cancelledResult({ inputDuplicates });

		onLog('section', 'Sync check');
		onLog('info', 'Fetching existing records via CAR export...');
		let existing: Map<string, ExistingRecord> = new Map();
		let carOk = true;
		try {
			existing = await fetchExistingRecords(
				client,
				(count) => onLog('progress', `  Fetched ${count.toLocaleString()} existing records...`),
				options.fresh,
				signal
			);
		} catch (error) {
			if (signal.aborted) return cancelledResult({ inputDuplicates });
			carOk = false;
			onLog(
				'warn',
				`CAR sync check unavailable: ${error instanceof Error ? error.message : String(error)}`
			);
			onLog(
				'warn',
				'Falling back to full writes. Existing records will be rejected by your PDS; new ones will land correctly.'
			);
			existing = new Map();
		}

		if (callbacks.isCancelled()) return cancelledResult({ inputDuplicates });

		const before = records.length;
		const inputUnique = records;
		records = filterNewRecords(records, existing);
		const newToTeal = new Set(records);
		const alreadyInTeal = inputUnique.filter((record) => !newToTeal.has(record));
		const skippedExisting = before - records.length;
		if (carOk) {
			if (skippedExisting > 0)
				onLog('info', `Skipped ${skippedExisting.toLocaleString()} already-imported record(s)`);
			onLog('success', `${records.length.toLocaleString()} new record(s) to import`);
		} else {
			onLog(
				'info',
				`${records.length.toLocaleString()} record(s) queued for import (deduplication skipped)`
			);
		}

		if (records.length === 0) {
			onLog('success', 'Nothing to import: all records already exist in Teal.');
			let rockskySuccessCount = 0;
			let rockskyErrorCount = 0;
			let cancelled = false;
			if (options.rocksky) {
				const cross = await crossPostToRocksky(
					client,
					alreadyInTeal,
					options,
					callbacks,
					signal,
					stopGate
				);
				rockskySuccessCount = cross.successCount;
				rockskyErrorCount = cross.errorCount;
				cancelled = cross.cancelled;
			}
			return {
				successCount: 0,
				errorCount: 0,
				cancelled,
				skippedExisting,
				inputDuplicates,
				queuedRecords: 0,
				rockskySuccessCount,
				rockskyErrorCount
			};
		}

		records = sortRecords(records, options.reverseOrder);
		const rockskyPlays = [...records, ...alreadyInTeal];

		if (!options.dryRun) {
			clearExistingRecordsCache(client.assertDid);
		}

		onLog('section', 'Publishing');
		onLog('warn', 'Keep this window open while publishing.');
		let lastProgress: PublishProgress | null = null;
		const result: PublishResult = await publishRecords(
			client,
			records,
			options.dryRun,
			{
				onProgress: (progress) => {
					lastProgress = progress;
					stopGate.noteProgress(progress);
					onWaiting(progress.waiting ?? null);
					onProgress(progress);
				},
				onLog: (level, message) => {
					stopGate.noteLog(level, message);
					onLog(level as LogEntry['level'], message);
				},
				isCancelled: stopGate.isCancelled,
				retryNow: callbacks.retryNow
			},
			'publish',
			options.dangerZone
		);

		if (options.dryRun) {
			onLog('success', 'Dry run complete. No records were written.');
		}

		if (options.rocksky && !options.dryRun && !result.cancelled && lastProgress) {
			const done = records.length;
			onProgress({
				...(lastProgress as PublishProgress),
				recordsProcessed: done,
				totalRecords: done,
				successCount: result.successCount,
				errorCount: result.errorCount
			});
		}

		if (!options.dryRun && !result.cancelled && result.successCount > 0) {
			try {
				await client.call(com.atproto.repo.createRecord, {
					repo: client.assertDid,
					collection: 'click.croft.toolkit.use',
					record: {
						$type: 'click.croft.toolkit.use',
						tool: {
							$type: 'click.croft.tools.malachite',
							recordsImported: result.successCount,
							mode: source
						},
						createdAt: new Date().toISOString()
					}
				});
			} catch (error) {
				onLog(
					'warn',
					`Failed to log toolkit usage: ${error instanceof Error ? error.message : String(error)}`
				);
			}
		}

		let rockskySuccessCount = 0;
		let rockskyErrorCount = 0;
		let crossCancelled = false;
		if (options.rocksky && !result.cancelled) {
			const cross = await crossPostToRocksky(
				client,
				rockskyPlays,
				options,
				callbacks,
				signal,
				stopGate
			);
			rockskySuccessCount = cross.successCount;
			rockskyErrorCount = cross.errorCount;
			crossCancelled = cross.cancelled;
		}

		return {
			successCount: result.successCount,
			errorCount: result.errorCount,
			cancelled: result.cancelled || crossCancelled,
			skippedExisting,
			inputDuplicates,
			queuedRecords: records.length,
			rockskySuccessCount,
			rockskyErrorCount
		};
	};

	try {
		return await run();
	} catch (error) {
		if (abort.signal.aborted && callbacks.isCancelled()) {
			return cancelledResult();
		}
		throw error;
	} finally {
		clearInterval(poll);
		onWaiting(null);
	}
}
