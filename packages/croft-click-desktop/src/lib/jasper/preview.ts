/**
 * The first desktop version of Jasper: say what an Instagram export holds. It
 * reads the ZIP with Jasper's own parser and sends nothing anywhere.
 */

import { previewExport } from '@ewanc26/jasper/browser';

/** One post or story, with what an import would need to know about it. */
export interface ExportItem {
	/** The time an import would give the record, or null if the export has none. */
	createdAt: string | null;
	isStory: boolean;
	hasVideo: boolean;
}

export interface ExportPreview {
	items: ExportItem[];
	posts: number;
	stories: number;
	photos: number;
	videos: number;
	/** Posts and stories left out because a photo or video is not in the ZIP. */
	missing: number;
	/** Entries Jasper could not read at all. */
	unreadable: number;
	/** Dates of the oldest and newest, in this computer's time zone. */
	range: { first: string; last: string } | null;
}

function localDay(date: Date): string {
	const two = (value: number) => String(value).padStart(2, '0');
	return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export async function previewInstagramExport(file: File): Promise<ExportPreview> {
	// Less a second, as the parser may round its stand-in time down.
	const started = Date.now() - 1000;
	const { posts: all, unreadable } = await previewExport(file);
	const found = all.filter((post) => !post.skipped);
	const media = found.flatMap((post) => post.media);
	// The parser gives an undated post the present time.
	const dated = (date: Date) => date.getTime() < started;
	const times = found
		.map((post) => post.createdAt)
		.filter(dated)
		.map((date) => date.getTime())
		.sort((a, b) => a - b);
	return {
		items: found.map((post) => ({
			createdAt: dated(post.createdAt) ? post.createdAt.toISOString() : null,
			isStory: post.isStory === true,
			hasVideo: post.media.some((item) => item.type === 'video')
		})),
		posts: found.filter((post) => !post.isStory).length,
		stories: found.filter((post) => post.isStory).length,
		photos: media.filter((item) => item.type === 'image').length,
		videos: media.filter((item) => item.type === 'video').length,
		missing: all.length - found.length,
		unreadable,
		range: times.length
			? { first: localDay(new Date(times[0])), last: localDay(new Date(times[times.length - 1])) }
			: null
	};
}
