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
	sliders: SliderDef[];
	toggles?: { path: string; label: string }[];
}

/** The editor's sections in the order the in-game editor presents them. */
export const SECTIONS: SectionDef[] = [
	{
		id: 'face',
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
		label: 'Hair',
		grid: { part: 'hair', path: 'hair.style' },
		colour: { path: 'hair.colour', label: 'Hair colour' },
		sliders: [],
		toggles: [{ path: 'hair.flip', label: 'Flip hair' }]
	},
	{
		id: 'eyebrows',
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
		label: 'Nose',
		grid: { part: 'nose', path: 'nose.style' },
		sliders: [
			{ path: 'nose.scale', label: 'Size' },
			{ path: 'nose.yPosition', label: 'Height' }
		]
	},
	{
		id: 'mouth',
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
		label: 'Facial hair',
		colour: { path: 'facialHair.colour', label: 'Facial hair colour' },
		sliders: [
			{ path: 'facialHair.mustache', label: 'Mustache style' },
			{ path: 'facialHair.beard', label: 'Beard style' },
			{ path: 'facialHair.scale', label: 'Mustache size' },
			{ path: 'facialHair.yPosition', label: 'Mustache height' }
		]
	},
	{
		id: 'glasses',
		label: 'Glasses',
		colour: { path: 'glasses.colour', label: 'Glasses colour' },
		sliders: [
			{ path: 'glasses.style', label: 'Style' },
			{ path: 'glasses.scale', label: 'Size' },
			{ path: 'glasses.yPosition', label: 'Height' }
		]
	},
	{
		id: 'mole',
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
	{ path: 'weight', label: 'Weight' },
	{ path: 'favouriteColour', label: 'Favourite colour' }
];
