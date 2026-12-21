import type { OrderedPart } from '@ewanc26/mii';

export interface SliderDef {
	path: string;
	label: string;
}

export interface SectionDef {
	id: string;
	label: string;
	grid?: { part: OrderedPart; path: string };
	colour?: { path: string; label: string };
	/** Styles few enough for one page of pictures, with no documented in-game order. */
	choices?: { path: string; label: string }[];
	sliders: SliderDef[];
	toggles?: { path: string; label: string }[];
	/** The part of the sketch this section changes, as an SVG viewBox. */
	crop: string;
}

/** The editor's sections in the order the in-game editor presents them. */
export const SECTIONS: SectionDef[] = [
	{
		id: 'face',
		crop: '76 72 360 370',
		label: 'Face',
		grid: { part: 'face', path: 'face.shape' },
		colour: { path: 'face.skin', label: 'Skin colour' },
		sliders: [
			{ path: 'face.feature', label: 'Facial feature' },
			{ path: 'face.wrinkles', label: 'Wrinkles' },
			{ path: 'face.makeup', label: 'Makeup' }
		]
	},
	{
		id: 'hair',
		crop: '36 40 440 440',
		label: 'Hair',
		grid: { part: 'hair', path: 'hair.style' },
		colour: { path: 'hair.colour', label: 'Hair colour' },
		sliders: [],
		toggles: [{ path: 'hair.flip', label: 'Flip hair' }]
	},
	{
		id: 'eyebrows',
		crop: '136 150 240 180',
		label: 'Eyebrows',
		grid: { part: 'eyebrows', path: 'eyebrows.style' },
		colour: { path: 'eyebrows.colour', label: 'Eyebrow colour' },
		sliders: [
			{ path: 'eyebrows.scale', label: 'Size' },
			{ path: 'eyebrows.yScale', label: 'Thickness' },
			{ path: 'eyebrows.rotation', label: 'Rotation' },
			{ path: 'eyebrows.xSpacing', label: 'Spacing' },
			{ path: 'eyebrows.yPosition', label: 'Height' }
		]
	},
	{
		id: 'eyes',
		crop: '136 180 240 180',
		label: 'Eyes',
		grid: { part: 'eyes', path: 'eyes.style' },
		colour: { path: 'eyes.colour', label: 'Eye colour' },
		sliders: [
			{ path: 'eyes.scale', label: 'Size' },
			{ path: 'eyes.yScale', label: 'Thickness' },
			{ path: 'eyes.rotation', label: 'Rotation' },
			{ path: 'eyes.xSpacing', label: 'Spacing' },
			{ path: 'eyes.yPosition', label: 'Height' }
		]
	},
	{
		id: 'nose',
		crop: '166 230 180 135',
		label: 'Nose',
		grid: { part: 'nose', path: 'nose.style' },
		sliders: [
			{ path: 'nose.scale', label: 'Size' },
			{ path: 'nose.yPosition', label: 'Height' }
		]
	},
	{
		id: 'mouth',
		crop: '156 295 200 150',
		label: 'Mouth',
		grid: { part: 'mouth', path: 'mouth.style' },
		colour: { path: 'mouth.colour', label: 'Mouth colour' },
		sliders: [
			{ path: 'mouth.scale', label: 'Size' },
			{ path: 'mouth.yScale', label: 'Thickness' },
			{ path: 'mouth.yPosition', label: 'Height' }
		]
	},
	{
		id: 'facialHair',
		crop: '116 280 280 210',
		label: 'Facial hair',
		colour: { path: 'facialHair.colour', label: 'Facial hair colour' },
		choices: [
			{ path: 'facialHair.mustache', label: 'Moustache style' },
			{ path: 'facialHair.beard', label: 'Beard style' }
		],
		sliders: [
			{ path: 'facialHair.scale', label: 'Moustache size' },
			{ path: 'facialHair.yPosition', label: 'Moustache height' }
		]
	},
	{
		id: 'glasses',
		crop: '106 165 300 225',
		label: 'Glasses',
		colour: { path: 'glasses.colour', label: 'Glasses colour' },
		choices: [{ path: 'glasses.style', label: 'Glasses style' }],
		sliders: [
			{ path: 'glasses.scale', label: 'Size' },
			{ path: 'glasses.yPosition', label: 'Height' }
		]
	},
	{
		id: 'mole',
		crop: '76 72 360 370',
		label: 'Mole',
		sliders: [
			{ path: 'mole.scale', label: 'Size' },
			{ path: 'mole.xPosition', label: 'Horizontal position' },
			{ path: 'mole.yPosition', label: 'Vertical position' }
		],
		toggles: [{ path: 'mole.enabled', label: 'Show mole' }]
	}
];

export const BASIC_SLIDERS: SliderDef[] = [
	{ path: 'height', label: 'Height' },
	{ path: 'weight', label: 'Weight' }
];
