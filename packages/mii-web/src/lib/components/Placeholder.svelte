<script lang="ts">
	import type { Mii } from '@ewanc26/mii';

	let { mii }: { mii: Mii } = $props();

	// Schematic colours, chosen for this sketch only. They are not the Wii U's palettes, so
	// a skin or hair index shows a distinct tone, not the real one.
	const SKIN = ['#f6dcc4', '#f0c9a4', '#e3b088', '#d29a6e', '#b87a52', '#8f5a3a'];
	const HAIR = ['#1b1b1f', '#3a2a1e', '#6b4a2b', '#9a6b3c', '#c9a062', '#e6d3a3', '#8a8a8a', '#f2f2f2'];
	const RIM = ['#2b2b2b', '#6b4a2b', '#3a6ea5', '#a33b3b', '#c9a23a', '#d9d9d9'];

	// Positions and sizes follow the sliders; shapes are simplified to a few outlines.
	const eyeY = $derived(60 + (mii.eyes.yPosition ?? 12) * 1.6);
	const eyeDx = $derived(14 + (mii.eyes.xSpacing ?? 2) * 1.4);
	const eyeR = $derived(3 + (mii.eyes.scale ?? 4) * 0.5);
	const browY = $derived(eyeY - 12 - (18 - (mii.eyebrows.yPosition ?? 10)) * 0.2);
	const noseY = $derived(70 + (mii.nose.yPosition ?? 9) * 1.4);
	const mouthY = $derived(80 + (mii.mouth.yPosition ?? 13) * 1.2);
	const mouthW = $derived(8 + (mii.mouth.scale ?? 4) * 1.5);
	const width = $derived(60 + (mii.weight ?? 64) * 0.25);
	const tall = $derived(130 + (mii.height ?? 64) * 0.3);

	const skin = $derived(SKIN[mii.face.skin] ?? SKIN[0]);
	const hair = $derived(HAIR[mii.hair.colour] ?? HAIR[0]);
	const hairShift = $derived(mii.hair.flip ? 4 : -4);
	// Longer hair for the female body, shorter cap for the male.
	const hairDrop = $derived(mii.sex === 'female' ? 34 : 14);
	const beard = $derived((mii.facialHair?.beard ?? 0) > 0);
	const mustache = $derived((mii.facialHair?.mustache ?? 0) > 0);
	const glasses = $derived((mii.glasses?.style ?? 0) > 0);
	const rim = $derived(RIM[mii.glasses?.colour ?? 0] ?? RIM[0]);

	// A brow is a short arc, not a bar: it rises slightly toward the middle.
	const brow = (cx: number) => `M${cx - 7} ${browY} Q${cx} ${browY - 3} ${cx + 7} ${browY}`;
</script>

<figure>
	<!-- The viewBox is cropped to the head and body, so the face fills the frame. -->
	<svg viewBox="20 26 120 146" role="img" aria-label={`Simplified preview of ${mii.name || 'this Mii'}`}>
		<ellipse cx="80" cy={tall - 25} rx={width / 2} ry="26" fill="#3a98cc" opacity="0.8" />
		<!-- Hair sits behind the face: a cap, lengthened for the female body. -->
		<ellipse cx={80 + hairShift} cy={hairDrop + 40} rx="42" ry={hairDrop + 30} fill={hair} />
		<ellipse cx="80" cy="82" rx="38" ry="46" fill={skin} stroke="#8f6f50" />
		{#if beard}<path d="M46 100 Q80 150 114 100 Q104 124 80 128 Q56 124 46 100 Z" fill={hair} opacity="0.9" />{/if}
		<path d={brow(80 - eyeDx)} fill="none" stroke="#4a3a2a" stroke-width="2.5" stroke-linecap="round" />
		<path d={brow(80 + eyeDx)} fill="none" stroke="#4a3a2a" stroke-width="2.5" stroke-linecap="round" />
		<circle cx={80 - eyeDx} cy={eyeY} r={eyeR} fill="#1c2b36" />
		<circle cx={80 + eyeDx} cy={eyeY} r={eyeR} fill="#1c2b36" />
		{#if glasses}
			<circle cx={80 - eyeDx} cy={eyeY} r={eyeR + 5} fill="none" stroke={rim} stroke-width="1.8" />
			<circle cx={80 + eyeDx} cy={eyeY} r={eyeR + 5} fill="none" stroke={rim} stroke-width="1.8" />
			<line x1={80 - eyeDx + eyeR + 5} x2={80 + eyeDx - eyeR - 5} y1={eyeY} y2={eyeY} stroke={rim} stroke-width="1.5" />
		{/if}
		<line x1="80" x2="80" y1={noseY - 6} y2={noseY + 3} stroke="#8f6f50" stroke-width="2" />
		{#if mustache}<path d={`M${80 - 9} ${mouthY - 4} q9 -3 18 0`} fill="none" stroke={hair} stroke-width="2.5" stroke-linecap="round" />{/if}
		<path d={`M${80 - mouthW / 2} ${mouthY} q${mouthW / 2} 6 ${mouthW} 0`} fill="none" stroke="#7a3b3b" stroke-width="2" stroke-linecap="round" />
		{#if mii.mole.enabled}<circle cx={80 + (mii.mole.xPosition ?? 2) * 2} cy={60 + (mii.mole.yPosition ?? 20) * 1.1} r="1.8" fill="#4a3a2a" />{/if}
	</svg>
	<figcaption>
		Simplified preview of this Mii. Shapes and colours are schematic, not the real Wii U look, which needs a
		face library from your own console.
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
