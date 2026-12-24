/**
 * The first desktop version of Tourmaline: read Teal plays and count them with
 * Tourmaline's own fetching, deduplication and aggregation. No artist lookups,
 * so nothing is asked of third-party services.
 */

import { streamScrobbleBatch } from '../../../../tourmaline/src/lib/server/scrobbles';
import { Aggregator } from '../../../../tourmaline/src/lib/analysis/aggregator';
import { collapseCrossSource } from '../../../../tourmaline/src/lib/analysis/cross-source-dedupe';
import { deduplicateScrobbles } from '../../../../tourmaline/src/lib/analysis/migrated-dedupe';
import type { TealScrobble } from '../../../../tourmaline/src/lib/types';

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
	/** Days in a row, or null if there is nothing to count. */
	longestStreak: { start: string; end: string; length: number } | null;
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
	signal: AbortSignal
): Promise<TealScrobble[] | null> {
	const plays: TealScrobble[] = [];
	// The export download cannot be interrupted, so a stop abandons it instead.
	const stopped = new Promise<null>((resolve) => {
		if (signal.aborted) resolve(null);
		signal.addEventListener('abort', () => resolve(null), { once: true });
	});
	let cursor: string | null = null;
	let done = false;

	while (!done) {
		const events = streamScrobbleBatch(pds, did, cursor);
		for (;;) {
			const next = await Promise.race([events.next(), stopped]);
			if (next === null || signal.aborted) return null;
			if (next.done) break;
			const event = next.value;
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
		}
		if (!done && !cursor) throw new Error('The server ended the list of plays early.');
	}

	return collapseCrossSource(deduplicateScrobbles(plays)).scrobbles.sort(
		(a, b) => (Date.parse(a.playedTime) || 0) - (Date.parse(b.playedTime) || 0)
	);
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
		longestStreak: data.longestScrobbleStreak,
		busiestHour: data.scrobblesByHour.indexOf(Math.max(...data.scrobblesByHour)),
		first: dated[0].playedTime.slice(0, 10),
		last: dated[dated.length - 1].playedTime.slice(0, 10),
		topArtists: data.topArtists.slice(0, 10),
		topTracks: data.topTracks.slice(0, 10),
		topAlbums: data.topAlbums.slice(0, 10)
	};
}
