import { convertModel, type Mii } from '@ewanc26/mii';
import { CAMERAS, drawHead, type Archive, type HeadPicture } from '@ewanc26/mii/render';

let last: Promise<unknown> = Promise.resolve();

/**
 * Draws a head from the user's face library. Drawing blocks the page for a moment, so heads
 * wait their turn with a pause between them. `undefined` if it was no longer wanted, or the
 * library has nothing to draw.
 */
export function queueHead(archive: Archive, mii: Mii, size: number, yaw: number, wanted: () => boolean, expression = 0): Promise<HeadPicture | undefined> {
	const job = last.then(async () => {
		await new Promise((done) => setTimeout(done, 0));
		if (!wanted()) return undefined;
		// The library is the Wii U's, so a Wii Mii is shown as it would arrive there.
		const shown = mii.generation === 'wii' ? convertModel(mii, 'wiiu').mii : mii;
		const head = await drawHead(archive, shown, { size, maskSize: Math.min(512, size * 2), camera: CAMERAS.icon, turn: { yaw }, expression });
		// A library without the shapes gives an empty picture, which is no better than none.
		return head.rgba.some((v) => v !== 0) ? head : undefined;
	});
	last = job.catch(() => undefined);
	return job;
}
