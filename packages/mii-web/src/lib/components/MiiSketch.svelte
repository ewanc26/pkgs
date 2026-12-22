<script lang="ts" module>
	import type { Mii } from '@ewanc26/mii';

	/** Width and height of the frame parts are placed in. */
	export const FRAME = 512;
	/** The whole portrait, as an SVG viewBox. */
	export const PORTRAIT = '10 0 492 538';
	/** How far up a Mii stands in the portrait: a taller one shows more body. */
	export const riseOf = (mii: Mii): number => (mii.height - 64) * 0.62;
	/** The whole figure, head to feet, as an SVG viewBox. */
	export const WHOLE = '-80 80 672 830';
	/** Where the feet stand in the whole view. */
	const GROUND = 890;

	/**
	 * Our own body's measurements in the 512 frame. The proportions were measured from whole-body pictures
	 * (outline of shirt, trousers and head across a grid of heights and weights), then fitted with straight lines.
	 */
	export const bodyOf = (mii: Mii) => {
		const a = mii.height / 127;
		const b = mii.weight / 127;
		/** Picture pixels to frame units: the head is the yardstick. */
		const k = 1.44;
		const neck = 414;
		const waist = neck + k * (48 + 77 * a);
		const feet = waist + k * (80 + 112 * a);
		const shoulder = (k * ((38 + 4 * a) + b * (32 + 24 * a))) / 2;
		const legs = (k * ((28 + 16 * a) + b * (24 + 32 * a))) / 2;
		const reach = (k * ((74 + 76 * a) + b * (36 + 44 * a))) / 2;
		const armWidth = k * (6 + 8 * b + 2 * a);
		return { neck, waist, crotch: waist + (feet - waist) * 0.22, feet, shoulder, hip: shoulder * 0.92, legs, reach, armWidth, hand: neck + k * (59 + 95 * a) };
	};

	/** How far up the figure is moved: in the portrait a taller Mii shows more body; in the whole view the feet stay on the ground. */
	export const liftOf = (mii: Mii, whole = false): number => (whole ? bodyOf(mii).feet + 10 - GROUND : riseOf(mii));
</script>

<script lang="ts">
	import { featureOriginSpacing, featureOriginY, featureScale } from '@ewanc26/mii/render';
	import { EYES, FAVOURITE, GLASSES, HAIR, MOUTH, SKIN, hexOf, shade } from '../preview/palette.ts';
	import { browLook, eyeLook, faceLook, hairLook, mouthLook, noseLook } from '../preview/styles.ts';

	let {
		mii,
		view,
		label,
		headless = false,
		whole = false,
		yaw = 0
	}: {
		mii: Mii;
		/** Crop, in the placement model's 512-pixel frame; without one, the whole portrait. */
		view?: string;
		/** Accessible name; without one the drawing is decorative. */
		label?: string;
		/** Draw only the body, for a real head to go on top. */
		headless?: boolean;
		/** Show the whole figure, head to feet, unless a crop is given. */
		whole?: boolean;
		/** How far the head is turned, in degrees. The body leans a little the same way and its shoulders foreshorten. */
		yaw?: number;
	} = $props();

	// Drawn in the same frame as the package's placement model, so parts land where it puts them.
	const CX = 256;
	const CHIN = 422;
	const INK = '#1c1a1a';
	/** Texture sizes the placement model expects, for spacing. */
	const EYE_W = 76;
	const BROW_W = 144;
	const step = (rotation: number, neutral: number) => (rotation - neutral) * 11.25;
	const tallness = (yScale: number | undefined) => 0.64 + 0.12 * (yScale ?? 3);

	const skin = $derived(hexOf(SKIN, mii.face.skin));
	const hair = $derived(hexOf(HAIR, mii.hair.colour));
	const hairBack = $derived(shade(hair, 0.78));
	const beardColour = $derived(hexOf(HAIR, mii.facialHair.colour));
	const shirt = $derived(hexOf(FAVOURITE, mii.favouriteColour));
	const lip = $derived(hexOf(MOUTH, mii.mouth.colour));
	const rim = $derived(hexOf(GLASSES, mii.glasses.colour));

	const facePath = $derived.by(() => {
		const [top, a, b, c] = faceLook(mii.face.shape);
		// Right side down, then the same points mirrored back up, joined by a smooth curve.
		const down = [[95, top + 42], [124, 245], [a, 320], [b, 360], [c, 400]];
		const pts = [[0, top], ...down, [0, CHIN], ...down.toReversed().map(([x, y]) => [-x, y])];
		const at = (i: number) => pts[(i + pts.length) % pts.length];
		let d = `M${CX} ${top}`;
		for (let i = 0; i < pts.length; i++) {
			const [p, q, r, t] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
			d += ` C${CX + q[0] + (r[0] - p[0]) / 6} ${q[1] + (r[1] - p[1]) / 6} ${CX + r[0] - (t[0] - q[0]) / 6} ${r[1] - (t[1] - q[1]) / 6} ${CX + r[0]} ${r[1]}`;
		}
		return `${d} Z`;
	});

	// ─── hair ───────────────────────────────────────────────────────────────────
	const look = $derived(hairLook(mii.hair.style));
	const crown = $derived(faceLook(mii.face.shape)[0] - 18);
	const hat = $derived(look.extra === 'cap' || look.extra === 'beanie');
	/** Outer edge of the hair over the top of the head, left to right. */
	const dome = $derived(`M122 262 C112 ${(crown - 65.5) / 0.75} 400 ${(crown - 65.5) / 0.75} 390 262`);
	const HAIRLINE = {
		none: 'L380 236 C356 118 156 118 132 236 Z',
		straight: 'L378 262 L374 206 Q256 194 138 206 L134 262 Z',
		side: 'L380 256 C376 200 360 160 332 136 C276 176 200 178 134 256 Z',
		part: 'L380 258 C364 200 312 186 256 128 C200 186 148 200 132 258 Z',
		jagged: 'L380 258 L366 196 L340 222 L318 184 L288 220 L256 186 L226 222 L196 184 L172 222 L148 196 L132 258 Z'
	};
	const fringe = $derived(look.fringe === 'balding' || look.fringe === 'bald' ? undefined : `${dome} ${HAIRLINE[look.fringe]}`);
	const LENGTH_Y = { crop: 292, ear: 340, bob: 404, long: 474 };
	const FLARE = { crop: 0, ear: 8, bob: 20, long: 22 };
	const back = $derived.by(() => {
		if (look.fringe === 'bald') return undefined;
		const y = LENGTH_Y[look.length];
		const out = FLARE[look.length];
		if (look.fringe === 'balding') return 'M124 300 Q112 250 134 206 L160 300 Z M388 300 Q400 250 378 206 L352 300 Z';
		if (look.length === 'crop') return `${dome} L380 ${y} L132 ${y} Z`;
		return `${dome} C396 ${y - 60} ${390 + out} ${y - 40} ${394 + out} ${y} Q256 ${y + 16} ${118 - out} ${y} C${122 - out} ${y - 40} 116 ${y - 60} 122 262 Z`;
	});
	const waves = $derived.by(() => {
		if (look.extra !== 'wavy') return [];
		if (look.length === 'crop') return [150, 184, 220, 256, 292, 328, 362].map((x) => [x, crown + 14 + ((x - CX) / 11) ** 2 * 0.42, 24]);
		const dots: number[][] = [];
		for (let y = look.length === 'ear' ? 190 : 280; y <= LENGTH_Y[look.length]; y += 34) dots.push([112, y, 22], [400, y, 22]);
		return dots;
	});
	const spikes = $derived(
		look.extra === 'spiky'
			? [-64, -43, -22, 0, 22, 43, 64].map((deg) => {
					// Triangles fanned around the head's centre.
					const at = (angle: number, r: number) => `${CX + r * Math.sin((angle * Math.PI) / 180)} ${230 - r * Math.cos((angle * Math.PI) / 180)}`;
					return `M${at(deg - 15, 126)} L${at(deg, 186)} L${at(deg + 15, 126)} Z`;
				})
			: []
	);

	// ─── features ───────────────────────────────────────────────────────────────
	const eye = $derived.by(() => {
		const s = featureScale('eyes', mii.eyes.scale);
		return {
			...eyeLook(mii.eyes.style),
			dx: featureOriginSpacing(mii.eyes.xSpacing, s, EYE_W),
			y: featureOriginY('eyes', mii.eyes.yPosition, { scale: mii.eyes.scale, rotation: mii.eyes.rotation }),
			sx: s / 1.3,
			sy: (s / 1.3) * tallness(mii.eyes.yScale),
			turn: step(mii.eyes.rotation, 4),
			iris: hexOf(EYES, mii.eyes.colour)
		};
	});
	const brow = $derived.by(() => {
		const s = featureScale('eyebrows', mii.eyebrows.scale);
		const l = browLook(mii.eyebrows.style);
		return {
			...l,
			dx: featureOriginSpacing(mii.eyebrows.xSpacing, s, BROW_W),
			y: featureOriginY('eyebrows', mii.eyebrows.yPosition, undefined, { rotation: mii.eyebrows.rotation }),
			sx: s / 0.65,
			sy: (s / 0.65) * tallness(mii.eyebrows.yScale),
			turn: step(mii.eyebrows.rotation, 6),
			colour: hexOf(HAIR, mii.eyebrows.colour),
			width: [0, 5, 9, 14, 19][l.weight]
		};
	});
	const mouth = $derived.by(() => {
		const s = featureScale('mouth', mii.mouth.scale) / 1.3;
		return { kind: mouthLook(mii.mouth.style), y: featureOriginY('mouth', mii.mouth.yPosition), sx: s, sy: s * tallness(mii.mouth.yScale) };
	});
	const nose = $derived({ kind: noseLook(mii.nose.style), y: 241 + mii.nose.yPosition * 8.6, s: (0.5 + 0.2 * mii.nose.scale) / 1.3 });
	const NOSE_PATH = {
		hook: 'M4 -34 Q-2 -8 -14 6 Q-20 20 4 18',
		button: 'M-22 -6 Q-20 20 0 20 Q20 20 22 -6',
		arch: 'M-24 10 Q-20 -12 0 -12 Q20 -12 24 10',
		wide: 'M-24 -12 Q-46 -8 -36 10 Q-26 22 -12 12 Q0 22 12 12 Q26 22 36 10 Q46 -8 24 -12',
		long: 'M-8 -46 Q-8 -8 -24 8 Q-24 20 0 24 Q24 20 24 8 Q8 -8 8 -46',
		drop: 'M-8 -34 Q-28 14 -18 20 Q0 34 18 20 Q28 14 8 -34',
		bridge: 'M-16 -48 Q-12 -10 -28 16 Q-14 24 0 20 Q14 24 28 16 Q12 -10 16 -48'
	};

	const specs = $derived({ style: mii.glasses.style, y: 195 + mii.glasses.yPosition * 7.65, s: (42 + 19.4 * mii.glasses.scale) / 120 });
	const tash = $derived({ style: mii.facialHair.mustache, y: 273 + mii.facialHair.yPosition * 8.4, s: (13 + 6 * mii.facialHair.scale) / 37 });
	const TASH = ['', 'M-37 16 Q-30 -20 0 -18 Q30 -20 37 16 Q0 4 -37 16 Z', 'M-46 8 Q-22 -14 0 -4 Q22 -14 46 8 Q20 8 0 4 Q-20 8 -46 8 Z', 'M-46 54 V8 Q-40 -18 0 -14 Q40 -18 46 8 V54 H34 V12 Q26 0 0 0 Q-26 0 -34 12 V54 Z', 'M-46 10 Q-30 -12 0 -10 Q30 -12 46 10 Q0 0 -46 10 Z', 'M-14 26 H14 L6 42 H-6 Z'];
	const BEARD = ['', 'M226 408 Q256 396 286 408 L272 450 L256 436 L240 450 Z', 'M196 386 Q256 420 316 386 L304 440 L284 430 L268 456 L256 440 L244 456 L228 430 L208 440 Z', 'M132 290 Q150 384 256 400 Q362 384 380 290 Q392 400 330 442 L300 436 L276 462 L256 446 L236 462 L212 436 L182 442 Q120 400 132 290 Z', 'M130 260 L142 262 Q150 350 206 396 Q256 408 306 396 Q362 350 370 262 L382 260 Q384 372 296 432 Q256 442 216 432 Q128 372 130 260 Z', 'M130 268 Q160 334 200 330 Q256 318 312 330 Q352 334 382 268 Q388 400 296 440 Q256 450 216 440 Q124 400 130 268 Z M212 350 Q256 334 300 350 Q296 386 256 388 Q216 386 212 350 Z'];

	const fig = $derived(bodyOf(mii));
	/**
	 * A flat body cannot really turn, so this is a sketch of one: the neck moves a little toward the turn and
	 * the shoulders and arms narrow as they face away. Zero turn leaves the body as it was.
	 */
	const bodyTurn = $derived.by(() => {
		const r = (yaw * Math.PI) / 180;
		const squash = 0.82 + 0.18 * Math.cos(r);
		const lean = Math.sin(r) * 14;
		return `translate(${CX + lean} 0) scale(${squash} 1) translate(${-CX} 0)`;
	});
	/** Grey trousers, red for a favourite (as the Mii Channel dressed them). */
	const trousers = $derived(mii.favourite ? '#a0302c' : '#5b5d66');
	const SHOES = '#3a2f2a';
	/** Crops stay on the part they show. */
	const rise = $derived(view ? 0 : liftOf(mii, whole));
	const torso = $derived.by(() => {
		const { neck, waist, shoulder: s, hip: h } = fig;
		return `M${CX - 14} ${neck} Q${CX - s} ${neck + 2} ${CX - s} ${neck + 22} L${CX - h} ${waist} L${CX + h} ${waist} L${CX + s} ${neck + 22} Q${CX + s} ${neck + 2} ${CX + 14} ${neck} Z`;
	});
	const mole = $derived({ x: 145.5 + mii.mole.xPosition * 13.7, y: 165 + mii.mole.yPosition * 8.35, r: 2 + mii.mole.scale * 1.12 });
</script>

{#snippet oneEye()}
	{#if eye.kind === 'open'}
		<ellipse rx="29" ry="29" fill="#fff" stroke={INK} stroke-width="7" />
		<circle r="17" fill={eye.iris} /><circle r="9" fill={INK} />
	{:else if eye.kind === 'almond'}
		<path d="M-42 4 Q-14 -40 40 -8 Q36 24 2 26 Q-28 26 -42 4 Z" fill="#fff" stroke={INK} stroke-width="7" stroke-linejoin="round" />
		<circle cx="4" cy="-3" r="17" fill={eye.iris} /><circle cx="4" cy="-3" r="9" fill={INK} />
	{:else if eye.kind === 'narrow'}
		<path d="M-44 0 Q-6 -24 42 2 Q0 22 -44 0 Z" fill="#fff" stroke={INK} stroke-width="7" stroke-linejoin="round" />
		<circle cx="2" r="10" fill={eye.iris} /><circle cx="2" r="5" fill={INK} />
	{:else if eye.kind === 'lidded'}
		<path d="M-42 6 Q-6 -36 38 -6" fill="none" stroke={INK} stroke-width="8" stroke-linecap="round" />
		<circle cx="4" cy="2" r="17" fill={eye.iris} /><circle cx="4" cy="2" r="9" fill={INK} />
	{:else if eye.kind === 'dot'}
		<circle r="16" fill={INK} />
	{:else if eye.kind === 'closed'}
		<path d="M-34 4 Q0 -14 34 4" fill="none" stroke={INK} stroke-width="8" stroke-linecap="round" />
	{:else}
		<path d="M-26 -18 L22 0 L-26 18" fill="none" stroke={INK} stroke-width="8" stroke-linecap="round" stroke-linejoin="round" />
	{/if}
	{#if eye.lashes}<path d="M-34 -14 L-54 -26 M-40 -2 L-62 -6" stroke={INK} stroke-width="6" stroke-linecap="round" />{/if}
{/snippet}

{#snippet oneBrow()}
	{#if brow.kind === 'dots'}
		{#each [-36, -18, 0, 18, 36] as x (x)}<circle cx={x} cy={Math.abs(x) * 0.15 - 4} r="4" fill={brow.colour} />{/each}
	{:else if brow.kind !== 'none'}
		<path
			d={{ arch: 'M-40 2 Q-10 -18 38 10', flat: 'M-38 -6 L36 8', peak: 'M-42 6 L-16 -12 L38 10', sag: 'M-38 -4 Q2 18 36 -8' }[brow.kind]}
			fill="none"
			stroke={brow.colour}
			stroke-width={brow.width}
			stroke-linecap={brow.kind === 'arch' ? 'round' : 'butt'}
			stroke-linejoin="round"
		/>
	{/if}
{/snippet}

<svg viewBox={view ?? (whole ? WHOLE : PORTRAIT)} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'}>
	<g transform={`translate(0 ${-rise})`} data-part="figure">
	{#if !headless}
	<g transform={mii.hair.flip ? 'translate(512) scale(-1 1)' : undefined} data-part="hair-back">
		{#if look.extra === 'afro'}<ellipse cx={CX} cy={crown + 112} rx="172" ry="142" fill={hairBack} />{/if}
		{#if look.extra === 'buns'}<circle cx="112" cy="150" r="46" fill={hairBack} /><circle cx="400" cy="150" r="46" fill={hairBack} />{/if}
		{#if look.extra === 'highTails'}
			<path d="M130 180 Q50 190 58 330 Q66 420 96 440 Q124 380 128 270 Z M382 180 Q462 190 454 330 Q446 420 416 440 Q388 380 384 270 Z" fill={hairBack} />
		{:else if look.extra === 'lowTails'}
			<path d="M140 320 Q84 360 82 440 Q130 430 158 372 Z M372 320 Q428 360 430 440 Q382 430 354 372 Z" fill={hairBack} />
		{:else if look.extra === 'plaits'}
			{#each [0, 1, 2, 3] as i (i)}<ellipse cx={138 - i * 13} cy={352 + i * 32} rx="22" ry="19" fill={hairBack} /><ellipse cx={374 + i * 13} cy={352 + i * 32} rx="22" ry="19" fill={hairBack} />{/each}
		{:else if look.extra === 'sideTail'}
			<path d="M376 160 Q452 190 440 372 Q396 330 384 240 Z" fill={hairBack} />
		{/if}
		{#if look.extra === 'flat'}<path d={`M126 262 L134 ${crown - 6} Q${CX} ${crown - 16} 378 ${crown - 6} L386 262 Z`} fill={hair} />{/if}
		{#each spikes as d (d)}<path {d} fill={hair} />{/each}
		{#if back}<path d={back} fill={hairBack} />{/if}
		{#each waves as [x, y, r] (`${x},${y}`)}<circle cx={x} cy={y} {r} fill={hairBack} />{/each}
	</g>
	{/if}

	<g data-part="body" stroke-linecap="round" stroke-linejoin="round" transform={bodyTurn}>
		{#each [-1, 1] as side (side)}
			{@const hx = CX + side * (fig.reach - fig.armWidth * 0.8)}
			<path d={`M${CX + side * fig.shoulder * 0.8} ${fig.neck + 14} L${hx} ${fig.hand}`} stroke={shade(shirt, 0.8)} stroke-width={fig.armWidth + 6} />
			<path d={`M${CX + side * fig.shoulder * 0.8} ${fig.neck + 14} L${hx} ${fig.hand}`} stroke={shirt} stroke-width={fig.armWidth} />
			<circle cx={hx} cy={fig.hand} r={fig.armWidth * 0.95} fill={shirt} stroke={shade(shirt, 0.8)} stroke-width="3" />
			<rect x={side < 0 ? CX - fig.legs : CX + 3} y={fig.crotch - 8} width={fig.legs - 3} height={fig.feet - fig.crotch + 8} rx="6" fill={trousers} stroke={shade(trousers, 0.8)} stroke-width="3" />
			<ellipse cx={CX + side * fig.legs * 0.55} cy={fig.feet - 4} rx={fig.legs * 0.62} ry="10" fill={SHOES} />
		{/each}
		<path d={`M${CX - fig.hip} ${fig.waist - 6} L${CX + fig.hip} ${fig.waist - 6} L${CX + fig.legs} ${fig.crotch + 10} L${CX - fig.legs} ${fig.crotch + 10} Z`} fill={trousers} stroke={shade(trousers, 0.8)} stroke-width="3" />
		<path d={torso} fill={shirt} stroke={shade(shirt, 0.8)} stroke-width="3" />
	</g>

	{#if !headless}
	<path d={facePath} fill={skin} stroke={shade(skin, 0.78)} stroke-width="3" />

	{#if mii.facialHair.beard > 0}<path d={BEARD[mii.facialHair.beard]} fill={beardColour} fill-rule="evenodd" />{/if}

	<g transform={`translate(${CX} ${mouth.y}) scale(${mouth.sx} ${mouth.sy})`} data-part="mouth" stroke-linecap="round" stroke-linejoin="round">
		{#if mouth.kind === 'lips' || mouth.kind === 'smallLips' || mouth.kind === 'thinLips'}
			<g transform={mouth.kind === 'smallLips' ? 'scale(.5 1.2)' : mouth.kind === 'thinLips' ? 'scale(1 .5)' : undefined}>
				<path d="M-42 0 Q-18 -18 0 -10 Q18 -18 42 0 Z" fill={shade(lip, 0.68)} /><path d="M-42 0 Q0 34 42 0 Z" fill={lip} />
			</g>
		{:else if mouth.kind === 'dot'}<ellipse rx="10" ry="12" fill={INK} />
		{:else if mouth.kind === 'open'}<path d="M-28 6 Q0 -32 28 6 Q0 26 -28 6 Z" fill={INK} /><path d="M-18 -4 Q0 -22 18 -4 Z" fill="#fff" />
		{:else if mouth.kind === 'grin'}<path d="M-46 -12 H46 Q36 24 0 24 Q-36 24 -46 -12 Z" fill={lip} stroke={INK} stroke-width="6" /><path d="M-38 -9 H38 L32 4 H-32 Z" fill="#fff" />
		{:else if mouth.kind === 'teeth'}<rect x="-40" y="-14" width="80" height="28" rx="12" fill="#fff" stroke={INK} stroke-width="6" /><path d="M-18 -12 V12 M0 -12 V12 M18 -12 V12" stroke={INK} stroke-width="4" />
		{:else}
			<path
				d={{ line: 'M-30 0 H30', smile: 'M-42 -8 Q0 24 42 -8', smirk: 'M-34 6 Q18 12 36 -10', frown: 'M-34 10 Q0 -18 34 10', wave: 'M-40 4 Q-20 -14 0 2 Q20 14 40 -2', pout: 'M8 -18 Q-14 -18 -4 -2 Q-18 14 8 16' }[mouth.kind]}
				fill="none"
				stroke={INK}
				stroke-width="6"
			/>
		{/if}
	</g>

	<g transform={`translate(${CX} ${nose.y}) scale(${nose.s})`} data-part="nose">
		{#if nose.kind === 'triangle'}<path d="M-14 6 L0 -8 L14 6 Z" fill={INK} />
		{:else if nose.kind === 'nostrils'}<ellipse cx="-8" rx="5" ry="6" fill={INK} /><ellipse cx="8" rx="5" ry="6" fill={INK} />
		{:else}<path d={NOSE_PATH[nose.kind]} fill="none" stroke={INK} stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />{/if}
	</g>

	{#if tash.style > 0}<path d={TASH[tash.style]} transform={`translate(${CX} ${tash.y}) scale(${tash.s})`} fill={beardColour} data-part="mustache" />{/if}

	{#each [-1, 1] as side (side)}
		<g transform={`translate(${CX + side * eye.dx} ${eye.y}) scale(${-side} 1) rotate(${eye.turn}) scale(${eye.sx} ${eye.sy})`} data-part="eye">{@render oneEye()}</g>
	{/each}

	<g transform={mii.hair.flip ? 'translate(512) scale(-1 1)' : undefined} data-part="hair-front">
		{#if hat}
			<path d={`${dome} L386 196 Q256 176 126 196 Z`} fill={shirt} />
			{#if look.extra === 'beanie'}<path d="M116 232 Q256 206 396 232 V182 Q256 156 116 182 Z" fill={shade(shirt, 0.82)} />
			{:else}<path d="M124 206 Q256 150 388 206 Q256 184 124 206 Z" fill={shade(shirt, 0.7)} />{/if}
		{:else if fringe}<path d={fringe} fill={hair} />{/if}
	</g>

	{#each [-1, 1] as side (side)}
		<g transform={`translate(${CX + side * brow.dx} ${brow.y}) scale(${-side} 1) rotate(${brow.turn}) scale(${brow.sx} ${brow.sy})`} data-part="brow">{@render oneBrow()}</g>
	{/each}

	{#if mii.mole.enabled}<circle cx={mole.x} cy={mole.y} r={mole.r} fill={INK} data-part="mole" />{/if}

	{#if specs.style > 0}
		{@const shades = specs.style >= 6}
		{@const round = specs.style >= 3 && specs.style <= 5}
		<g transform={`translate(${CX} ${specs.y}) scale(${specs.s})`} fill={shades ? rim : '#fff'} fill-opacity={shades ? 0.72 : 0.14} stroke={rim} stroke-width={specs.style === 7 ? 13 : 7} data-part="glasses">
			{#each [-1, 1] as side (side)}
				{#if round}<ellipse cx={side * 58} rx={specs.style === 4 ? 46 : 40} ry={specs.style === 4 ? 32 : 38} />
				{:else if specs.style === 6 || specs.style === 8}<path d={`M${side * 16} -24 H${side * 106} Q${side * 108} 34 ${side * 62} 34 Q${side * 20} 32 ${side * 16} -24 Z`} />
				{:else}<rect x={side * 60 - 44} y={specs.style === 2 ? -22 : -29} width="88" height={specs.style === 2 ? 44 : 58} rx="10" />{/if}
				<path d={`M${side * 104} -8 L${side * 120} -14`} />
			{/each}
			<path d="M-18 -6 Q0 -16 18 -6" fill="none" />
		</g>
	{/if}
	{/if}
	</g>
</svg>

<style>
	svg {
		display: block;
		width: 100%;
		height: 100%;
	}
</style>
