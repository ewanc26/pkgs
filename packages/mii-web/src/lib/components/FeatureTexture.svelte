<script lang="ts">
	import type { Archive, TexturePart } from '@ewanc26/mii/render';
	import type { Snippet } from 'svelte';
	import { featureImage, type FeatureImage, type Tints } from '../library/features.ts';

	/** One feature's real texture from the user's face library; `children` shows until, or unless, it decodes. */
	let { archive, part, style, tints, skin, children }: { archive: Archive; part: TexturePart; style: number; tints: Tints; skin: string; children: Snippet } = $props();
	let image = $state.raw<FeatureImage | undefined>();

	$effect(() => {
		let stale = false;
		featureImage(archive, part, style, tints).then(
			(found) => {
				if (!stale) image = found;
			},
			() => {
				if (!stale) image = undefined;
			}
		);
		return () => {
			stale = true;
		};
	});

	const draw = (img: FeatureImage) => (canvas: HTMLCanvasElement) => {
		canvas.width = img.width;
		canvas.height = img.height;
		canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(img.rgba), img.width, img.height), 0, 0);
	};
</script>

{#if image}<canvas style:background={skin} {@attach draw(image)}></canvas>{:else}{@render children()}{/if}

<style>
	canvas {
		width: 100%;
		height: 100%;
		object-fit: contain;
		padding: 0.4rem;
	}
</style>
