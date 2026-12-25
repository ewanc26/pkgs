/**
 * The first desktop version of Tourmaline: read Teal plays and count them with
 * Tourmaline's own fetching, deduplication and aggregation. No artist lookups,
 * so nothing is asked of third-party services.
 */

import {
	streamScrobbleBatch,
	type RetryReason
} from '../../../../tourmaline/src/lib/server/scrobbles';
import { Aggregator } from '../../../../tourmaline/src/lib/analysis/aggregator';
import { collapseCrossSource } from '../../../../tourmaline/src/lib/analysis/cross-source-dedupe';
import { deduplicateScrobbles } from '../../../../tourmaline/src/lib/analysis/migrated-dedupe';
import type { TealScrobble } from '../../../../tourmaline/src/lib/types';

const CAR_TIMEOUT_MS = 10 * 60 * 1000;
const CAR_IDLE_MS = 55_000;
const PAGE_TIMEOUT_MS = 55_000;
const PAGE_RETRIES = 5;

/** `task`, but give up waiting on it as soon as the person stops. */
export function untilStopped<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
	return new Promise((resolve, reject) => {
		const stop = () => reject(signal.reason);
		if (signal.aborted) stop();
		else signal.addEventListener('abort', stop, { once: true });
		task.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
	});
}

interface Ranked {
	name: string;
	artist?: string;
	count: number;
}

export interface ListeningSummary {
	plays: number;
	artists: number;
	tracks: number;
	minutes: number;
	daysListened: number;
	/** The most days in a row with a play. */
	longestStreak: number;
	/** 0 to 23, in this computer's time zone. */
	busiestHour: number;
	first: string;
	last: string;
	topArtists: Ranked[];
	topTracks: Ranked[];
	topAlbums: Ranked[];
}

/** Every Teal play in the account, oldest first. Returns null if stopped. */
export async function readPlays(
	pds: string,
	did: string,
	onProgress: (count: number) => void,
	signal: AbortSignal,
	{
		onWait,
		retryBaseMs
	}: { onWait?: (seconds: number, reason: RetryReason) => void; retryBaseMs?: number } = {}
): Promise<TealScrobble[] | null> {
	const plays: TealScrobble[] = [];
	let cursor: string | null = null;
	let done = false;

	try {
		while (!done) {
			// The web app's 55 second limit suits a serverless function, not this.
			const options = {
				signal,
				carTimeoutMs: CAR_TIMEOUT_MS,
				carIdleMs: CAR_IDLE_MS,
				pageTimeoutMs: PAGE_TIMEOUT_MS,
				maxRetries: PAGE_RETRIES,
				retryBaseMs,
				onRetry: (ms: number, reason: RetryReason) => onWait?.(Math.ceil(ms / 1000), reason)
			};
			for await (const event of streamScrobbleBatch(pds, did, cursor, options)) {
				if (event.type === 'scrobbles') {
					event.scrobbles.forEach((play, index) =>
						plays.push({
							...play,
							_tourmalineRecordKey: event.rkeys[index],
							_tourmalineCollection: event.collection
						})
					);
					onProgress(plays.length);
				} else {
					cursor = event.cursor;
					done = event.done;
				}
				signal.throwIfAborted();
			}
			if (!done && !cursor) throw new Error('The server ended the list of plays early.');
		}
	} catch (error) {
		if (signal.aborted) return null;
		throw error;
	}

	return collapseCrossSource(deduplicateScrobbles(plays)).scrobbles.sort(
		(a, b) => (Date.parse(a.playedTime) || 0) - (Date.parse(b.playedTime) || 0)
	);
}

/** The day in this computer's time zone, as the aggregator counts it. */
function localDay(time: string): string {
	const date = new Date(time);
	const two = (value: number) => String(value).padStart(2, '0');
	return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Returns null when no play has a usable time. */
export function summarise(plays: TealScrobble[]): ListeningSummary | null {
	const dated = plays.filter((play) => !Number.isNaN(Date.parse(play.playedTime)));
	if (dated.length === 0) return null;
	const aggregator = new Aggregator();
	aggregator.add(dated);
	const data = aggregator.snapshot();
	return {
		plays: data.totalScrobbles,
		artists: data.uniqueArtists,
		tracks: data.uniqueTracks,
		minutes: Math.round(data.totalMinutes),
		daysListened: data.daysScrobbled,
		// The aggregator only reports runs of two or more.
		longestStreak: data.longestScrobbleStreak?.length ?? 1,
		busiestHour: data.scrobblesByHour.indexOf(Math.max(...data.scrobblesByHour)),
		first: localDay(dated[0].playedTime),
		last: localDay(dated[dated.length - 1].playedTime),
		topArtists: data.topArtists.slice(0, 10),
		topTracks: data.topTracks.slice(0, 10),
		topAlbums: data.topAlbums.slice(0, 10)
	};
}
