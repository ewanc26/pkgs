import { EDITOR_ORDER_WIIU, RANGES, type Generation, type OrderedPart } from '@ewanc26/mii';

export interface GridCell {
	/** Style ID in the numbering of the generation being edited. */
	id: number;
	/** False for a style the generation's format cannot store (shown greyed out). */
	enabled: boolean;
}

export interface Grid {
	pages: GridCell[][];
	/** Whether the cells follow the in-game editor order. */
	editorOrder: boolean;
}

const STYLE_PATH: Record<OrderedPart, string> = {
	face: 'face.shape',
	hair: 'hair.style',
	eyebrows: 'eyebrows.style',
	eyes: 'eyes.style',
	nose: 'nose.style',
	mouth: 'mouth.style'
};

/**
 * Pages of style choices. For the Wii U the order is the in-game editor's
 * (3dbrew table); styles above the Wii's range are greyed when editing a Wii
 * Mii. The Wii's own ID order is not documented anywhere we may use, so a Wii
 * grid lists its IDs numerically and says so (`editorOrder: false`).
 */
export function gridFor(part: OrderedPart, generation: Generation): Grid {
	const wiiMax = RANGES.wii[STYLE_PATH[part]].max;
	if (generation === 'wiiu') {
		return {
			editorOrder: true,
			pages: EDITOR_ORDER_WIIU[part].map((page) => page.map((id) => ({ id, enabled: true })))
		};
	}
	const ids = Array.from({ length: wiiMax + 1 }, (_, i) => i);
	const pages: GridCell[][] = [];
	for (let i = 0; i < ids.length; i += 12) pages.push(ids.slice(i, i + 12).map((id) => ({ id, enabled: true })));
	return { editorOrder: false, pages };
}

/** The Wii-capable subset of a Wii U grid, used to grey cells out in a preview. */
export function wiiStyleMax(part: OrderedPart): number {
	return RANGES.wii[STYLE_PATH[part]].max;
}

/** One numeric page for a short list of styles (glasses, mustaches, beards). */
export function shortGrid(path: string, generation: Generation): Grid {
	const { min, max } = RANGES[generation][path];
	return { editorOrder: true, pages: [Array.from({ length: max - min + 1 }, (_, i) => ({ id: min + i, enabled: true }))] };
}
