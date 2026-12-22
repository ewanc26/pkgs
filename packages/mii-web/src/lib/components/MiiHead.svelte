<script lang="ts">
	import type { Mii } from '@ewanc26/mii';
	import type { Archive, HeadPicture } from '@ewanc26/mii/render';
	import { queueHead } from '../library/head.ts';
	import MiiSketch, { FRAME, PORTRAIT, WHOLE, liftOf } from './MiiSketch.svelte';

	/** The Mii's real head from the user's face library, over the sketch's body. The whole sketch shows until, or unless, it is drawn. */
	let {
		archive,
		mii,
		view,
		label,
		yaw = 0,
		expression = 0,
		whole = false,
		sizes = [512, 1024]
	}: {
		archive: Archive;
		mii: Mii;
		/** Crop, as for the sketch. */
		view?: string;
		label?: string;
		/** How far the head is turned, in degrees. The sketched body stays put. */
		yaw?: number;
		/** Index into the package's `EXPRESSIONS`. Only the real head shows it. */
		expression?: number;
		/** Show the whole figure, as for the sketch. */
		whole?: boolean;
		/** Pixels across the head's frame: a quick drawing first, then any finer ones. */
		sizes?: number[];
	} = $props();

	let head = $state.raw<HeadPicture | undefined>();

	$effect(() => {
		const wanted = $state.snapshot(mii) as Mii;
		const angle = yaw;
		const look = expression;
		let stale = false;
		(async () => {
			try {
				for (const size of sizes) {
					const drawn = await queueHead(archive, wanted, size, angle, () => !stale, look);
					if (stale) return;
					head = drawn;
				}
			} catch {
				if (!stale) head = undefined;
			}
		})();
		return () => {
			stale = true;
		};
	});

	const box = $derived((view ?? (whole ? WHOLE : PORTRAIT)).split(' ').map(Number));
	const rise = $derived(view ? 0 : liftOf(mii, whole));

	const draw = (picture: HeadPicture, [x, y, width, height]: number[], up: number) => (canvas: HTMLCanvasElement) => {
		const source = document.createElement('canvas');
		source.width = picture.width;
		source.height = picture.height;
		source.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(picture.rgba), picture.width, picture.height), 0, 0);
		// Finer pictures are shrunk a little: they have hard edges, and that smooths them.
		const scale = picture.width / FRAME / (picture.width > FRAME ? 1.5 : 1);
		canvas.width = Math.round(width * scale);
		canvas.height = Math.round(height * scale);
		const context = canvas.getContext('2d');
		if (!context) return;
		context.imageSmoothingQuality = 'high';
		context.drawImage(source, -x * scale, (-y - up) * scale, FRAME * scale, FRAME * scale);
	};
</script>

<div class="head">
	<MiiSketch {mii} {view} {label} {whole} {yaw} headless={head !== undefined} />
	{#if head}<canvas aria-hidden="true" {@attach draw(head, box, rise)}></canvas>{/if}
</div>

<style>
	.head {
		position: relative;
		width: 100%;
		height: 100%;
	}
	/* Fitted the way the sketch's viewBox is, so the two line up. */
	canvas {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: contain;
	}
</style>
