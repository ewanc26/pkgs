import { describe, expect, it } from 'vitest';
import { preferSpotifyHistoryFiles } from './read';

describe('Spotify export selection', () => {
	it('prefers StreamingHistory files from a folder', () => {
		const files = [
			new File(['{}'], 'StreamingHistory_music_0.json'),
			new File(['{}'], 'StreamingHistory_podcast_0.json'),
			new File(['{}'], 'Userdata.json')
		];
		expect(preferSpotifyHistoryFiles(files).map((file) => file.name)).toEqual([
			'StreamingHistory_music_0.json',
			'StreamingHistory_podcast_0.json'
		]);
	});

	it('keeps all files when none look like history exports', () => {
		const files = [new File(['{}'], 'a.json'), new File(['{}'], 'b.json')];
		expect(preferSpotifyHistoryFiles(files)).toHaveLength(2);
	});
});
