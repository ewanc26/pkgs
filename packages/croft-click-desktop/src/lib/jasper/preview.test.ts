import { BlobWriter, TextReader, ZipWriter, configure } from '@zip.js/zip.js';
import { describe, expect, it } from 'vitest';
import { previewInstagramExport } from './preview';

configure({ useWebWorkers: false });

async function exportZip(files: Record<string, unknown>): Promise<File> {
	const writer = new ZipWriter(new BlobWriter());
	for (const [name, content] of Object.entries(files)) {
		const text = typeof content === 'string' ? content : JSON.stringify(content);
		await writer.add(name, new TextReader(text));
	}
	return new File([await writer.close()], 'export.zip');
}

const post = (day: number, ...uris: string[]) => ({
	creation_timestamp: new Date(2025, 0, day, 12).getTime() / 1000,
	media: uris.map((uri) => ({
		uri,
		creation_timestamp: new Date(2025, 0, day, 12).getTime() / 1000
	}))
});

describe('previewInstagramExport', () => {
	it('counts posts, stories and media, and what is missing', async () => {
		const file = await exportZip({
			'your_instagram_activity/media/posts_1.json': [
				post(3, 'media/posts/a.jpg', 'media/posts/b.mp4'),
				post(5, 'media/posts/gone.jpg'),
				{ media: [{ uri: 'media/posts/a.jpg' }] },
				{ media: [{ uri: 'media/posts/a.jpg' }, {}] },
				{ title: 'no media' }
			],
			'your_instagram_activity/media/stories.json': {
				ig_stories: [post(1, 'media/stories/c.jpg')]
			},
			'media/posts/a.jpg': 'a',
			'media/posts/b.mp4': 'b',
			'top/media/stories/c.jpg': 'c'
		});
		const { items, ...preview } = await previewInstagramExport(file);
		expect(items.map((item) => item.createdAt !== null)).toEqual([true, false, true]);
		expect(items[0].hasVideo).toBe(true);
		expect(preview).toEqual({
			posts: 2,
			stories: 1,
			photos: 3,
			videos: 1,
			missing: 1,
			unreadable: 2,
			range: { first: '2025-01-01', last: '2025-01-03' }
		});
	});

	it('says when the ZIP is not an Instagram export', async () => {
		await expect(previewInstagramExport(await exportZip({ 'x.txt': 'x' }))).rejects.toThrow(
			'posts_1.json not found'
		);
	});

	it('does not quote a damaged file back', async () => {
		const file = await exportZip({ 'posts_1.json': '[{"title": "private words' });
		await expect(previewInstagramExport(file)).rejects.toThrow(
			/^The posts_1 file in this export is not valid JSON\.$/
		);
	});
});
