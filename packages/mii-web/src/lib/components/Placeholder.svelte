<script lang="ts">
	import type { Mii } from '@ewanc26/mii';

	let { mii }: { mii: Mii } = $props();
	// A schematic only: positions and sizes follow the sliders, shapes and colours do not.
	const eyeY = $derived(60 + (mii.eyes.yPosition ?? 12) * 1.6);
	const eyeDx = $derived(14 + (mii.eyes.xSpacing ?? 2) * 1.4);
	const eyeR = $derived(3 + (mii.eyes.scale ?? 4) * 0.5);
	const browY = $derived(eyeY - 12 - (18 - (mii.eyebrows.yPosition ?? 10)) * 0.2);
	const noseY = $derived(70 + (mii.nose.yPosition ?? 9) * 1.4);
	const mouthY = $derived(80 + (mii.mouth.yPosition ?? 13) * 1.2);
	const mouthW = $derived(8 + (mii.mouth.scale ?? 4) * 1.5);
	const width = $derived(60 + (mii.weight ?? 64) * 0.25);
	const tall = $derived(130 + (mii.height ?? 64) * 0.3);
	// A brow is a short arc, not a bar: it rises slightly toward the middle.
	const brow = (cx: number) => `M${cx - 7} ${browY} Q${cx} ${browY - 3} ${cx + 7} ${browY}`;
</script>

<figure>
	<!-- The viewBox is cropped to the head and body, so the face fills the frame. -->
	<svg viewBox="20 26 120 146" role="img" aria-label={`Placeholder sketch of ${mii.name || 'this Mii'}`}>
		<ellipse cx="80" cy={tall - 25} rx={width / 2} ry="26" fill="#3a98cc" opacity="0.8" />
		<ellipse cx="80" cy="82" rx="38" ry="46" fill="#e9c9a8" stroke="#8f6f50" />
		<path d={brow(80 - eyeDx)} fill="none" stroke="#4a3a2a" stroke-width="2.5" stroke-linecap="round" />
		<path d={brow(80 + eyeDx)} fill="none" stroke="#4a3a2a" stroke-width="2.5" stroke-linecap="round" />
		<circle cx={80 - eyeDx} cy={eyeY} r={eyeR} fill="#1c2b36" />
		<circle cx={80 + eyeDx} cy={eyeY} r={eyeR} fill="#1c2b36" />
		<line x1="80" x2="80" y1={noseY - 6} y2={noseY + 3} stroke="#8f6f50" stroke-width="2" />
		<path d={`M${80 - mouthW / 2} ${mouthY} q${mouthW / 2} 6 ${mouthW} 0`} fill="none" stroke="#7a3b3b" stroke-width="2" stroke-linecap="round" />
		{#if mii.mole.enabled}<circle cx={80 + (mii.mole.xPosition ?? 2) * 2} cy={60 + (mii.mole.yPosition ?? 20) * 1.1} r="1.8" fill="#4a3a2a" />{/if}
	</svg>
	<figcaption>
		Placeholder sketch. The real Wii U look needs a face library from your own console, which this
		editor can't render yet.
	</figcaption>
</figure>

<style>
	figure {
		margin: 0;
		display: grid;
		gap: 0.5rem;
		justify-items: center;
	}
	svg {
		width: min(14rem, 100%);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 0.75rem;
	}
	figcaption {
		font-size: 0.85rem;
		line-height: 1.5;
		color: var(--text-muted);
		text-align: center;
		max-width: 18rem;
	}
</style>
