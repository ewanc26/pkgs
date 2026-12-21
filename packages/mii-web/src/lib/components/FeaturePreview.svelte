<script lang="ts">
	import type { Archive } from '@ewanc26/mii/render';
	import type { Mii } from '@ewanc26/mii';
	import { SKIN, hexOf } from '../preview/palette.ts';
	import { featureImage, tintsOf, type FeatureImage } from '../library/features.ts';

	let { mii, archive }: { mii: Mii; archive: Archive } = $props();

	let images = $state<FeatureImage[]>([]);
	let failed = $state(false);

	$effect(() => {
		const wanted = [
			['eyes', mii.eyes?.style],
			['eyebrows', mii.eyebrows?.style],
			['nose', mii.nose?.style],
			['mouth', mii.mouth?.style]
		] as const;
		const tints = tintsOf(mii);
		let stale = false;
		(async () => {
			try {
				const found = await Promise.all(wanted.map(([part, style]) => (style === undefined ? undefined : featureImage(archive, part, style, tints))));
				if (!stale) {
					images = found.filter((x): x is FeatureImage => x !== undefined);
					failed = false;
				}
			} catch {
				if (!stale) failed = true;
			}
		})();
		return () => {
			stale = true;
		};
	});

	function paint(canvas: HTMLCanvasElement, image: FeatureImage) {
		canvas.width = image.width;
		canvas.height = image.height;
		canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(image.rgba), image.width, image.height), 0, 0);
	}
	function draw(canvas: HTMLCanvasElement, image: FeatureImage) {
		paint(canvas, image);
		return { update: (next: FeatureImage) => paint(canvas, next) };
	}
</script>

<figure class="features">
	<div class="row" style:background={hexOf(SKIN, mii.face.skin)}>
		{#each images as image (image.part)}
			<figure>
				<canvas use:draw={image} aria-label={`${image.part} style ${image.style}`}></canvas>
				<figcaption>{image.part} {image.style}</figcaption>
			</figure>
		{/each}
	</div>
	<figcaption>
		{failed ? 'Could not read these features from the face library.' : 'Your Mii’s features, drawn from your face library. Colours are approximate, and they are not placed on the face.'}
	</figcaption>
</figure>

<style>
	.features {
		margin: 0;
		display: grid;
		gap: 0.4rem;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
		padding: 0.5rem;
		border-radius: 0.5rem;
	}
	.row figure {
		margin: 0;
		text-align: center;
	}
	canvas {
		display: block;
		max-width: 8rem;
		height: auto;
		image-rendering: pixelated;
	}
	.row figcaption {
		font-size: 0.7rem;
		color: #1c1210;
	}
	.features > figcaption {
		font-size: 0.8rem;
		color: var(--text-dim);
	}
</style>
