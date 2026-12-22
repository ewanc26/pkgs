/**
 * What each style looks like, in a few words' worth of code. These are descriptions
 * ("long, straight fringe, plaits"), not traced outlines: the sketch draws its own simple
 * shapes from them, so nothing of Nintendo's artwork is stored here.
 */

export type HairLength = 'crop' | 'ear' | 'bob' | 'long';
export type Fringe = 'none' | 'straight' | 'side' | 'part' | 'jagged' | 'balding' | 'bald';
export type HairExtra =
	| 'lowTails' | 'highTails' | 'buns' | 'plaits' | 'spiky' | 'flat' | 'afro' | 'wavy' | 'sideTail' | 'cap' | 'beanie';
export interface HairLook {
	length: HairLength;
	fringe: Fringe;
	extra?: HairExtra;
}

const LENGTH: Record<string, HairLength> = { c: 'crop', e: 'ear', b: 'bob', l: 'long' };
const FRINGE: Record<string, Fringe> = { n: 'none', s: 'straight', d: 'side', p: 'part', j: 'jagged', x: 'balding', z: 'bald' };
const EXTRA: Record<string, HairExtra> = {
	t: 'lowTails', T: 'highTails', u: 'buns', a: 'plaits', k: 'spiky', f: 'flat', o: 'afro', w: 'wavy', y: 'sideTail', h: 'cap', b: 'beanie'
};

/** Length, fringe, extra, one code per hair style ID (0-131). */
const HAIR_CODES = (
	'bd cd cp lp ls ed ln lpw lp cp bp ej bd bj ld lpw bd ' +
	'lp cn cdt ls bs bp cn lnw bs cs lp cpa cpt cz cnk lj cj ' +
	'csb es cnf cs cnk cnf cj cx lpw cnf cd cn cdu cj cd cnk bp ' +
	'cd cp bpw cno cd cj cnh bp cn lj bdy cd bd edw cx cp cn ' +
	'cnw ej ed ldw bs bdk bd ejk cnw bd cdT csw cnw bd lp epw bd ' +
	'ldw cn ed cn cnw bj cs cs ld ej ld ldw cn ed bd ls ldw ' +
	'ld cd cst ld bd cjk bp cd lj csa cst cs cdu cj bd bn en ' +
	'cs bj cjw es bd bs bpk cjT cnw ld ls bp lpw'
).split(' ');

export function hairLook(style: number): HairLook {
	const [l, f, x] = HAIR_CODES[style] ?? HAIR_CODES[0];
	return { length: LENGTH[l], fringe: FRINGE[f], extra: x ? EXTRA[x] : undefined };
}
export const HAIR_LOOKS = HAIR_CODES.length;

export type EyeKind = 'open' | 'almond' | 'narrow' | 'lidded' | 'dot' | 'closed' | 'squeezed';
const EYE: Record<string, EyeKind> = { o: 'open', a: 'almond', s: 'narrow', v: 'lidded', d: 'dot', n: 'closed', x: 'squeezed' };
/** Eye kind per style ID (0-59); a trailing l means lashes. */
const EYE_CODES = (
	'al dl v o ol v a o o v ol v v d n o v a d o vl n s n ' +
	'sl vl n a ol ol a s v o d al s a a o al v al a o ol ol x ' +
	'a a s o s a a a a v al al'
).split(' ');
export function eyeLook(style: number): { kind: EyeKind; lashes: boolean } {
	const [k, l] = EYE_CODES[style] ?? EYE_CODES[0];
	return { kind: EYE[k], lashes: l === 'l' };
}
export const EYE_LOOKS = EYE_CODES.length;

export type BrowKind = 'arch' | 'flat' | 'peak' | 'sag' | 'dots' | 'none';
const BROW: Record<string, BrowKind> = { a: 'arch', f: 'flat', p: 'peak', s: 'sag', d: 'dots', n: 'none' };
/** Brow kind and weight (1 thin to 4 heavy) per style ID (0-23). */
const BROW_CODES = 'a2 a3 f3 a1 f3 p4 f3 a1 a2 a3 f1 a4 p3 s2 f4 p2 d1 a3 f3 a2 f3 p3 p3 n0'.split(' ');
export function browLook(style: number): { kind: BrowKind; weight: number } {
	const [k, w] = BROW_CODES[style] ?? BROW_CODES[0];
	return { kind: BROW[k], weight: Number(w) };
}
export const BROW_LOOKS = BROW_CODES.length;

export type MouthKind =
	| 'lips' | 'smallLips' | 'thinLips' | 'dot' | 'line' | 'smile' | 'smirk' | 'frown' | 'wave' | 'open' | 'grin' | 'teeth' | 'pout';
const MOUTH: Record<string, MouthKind> = {
	l: 'lips', k: 'smallLips', t: 'thinLips', d: 'dot', n: 'line', s: 'smile', r: 'smirk', f: 'frown', w: 'wave', o: 'open', g: 'grin', e: 'teeth', p: 'pout'
};
/** Mouth kind per style ID (0-35). */
const MOUTH_CODES = 'lldnktotwsflwlgrnefsrsgnlsolngfrpsew';
export const mouthLook = (style: number): MouthKind => MOUTH[MOUTH_CODES[style] ?? 'n'];
export const MOUTH_LOOKS = MOUTH_CODES.length;

export type NoseKind = 'triangle' | 'hook' | 'nostrils' | 'button' | 'arch' | 'wide' | 'long' | 'drop' | 'bridge';
const NOSE: Record<string, NoseKind> = {
	t: 'triangle', h: 'hook', n: 'nostrils', u: 'button', a: 'arch', w: 'wide', l: 'long', d: 'drop', b: 'bridge'
};
/** Nose kind per style ID (0-17). */
const NOSE_CODES = 'thnuawlwdlublhudwb';
export const noseLook = (style: number): NoseKind => NOSE[NOSE_CODES[style] ?? 't'];
export const NOSE_LOOKS = NOSE_CODES.length;

/** Face outline per shape (0-11): crown y, then half-widths at y 320, 360 and 400, to the nearest 5. */
const FACE: [number, number, number, number][] = [
	[100, 110, 85, 50], [100, 115, 100, 60], [85, 105, 90, 60], [100, 130, 125, 105],
	[100, 115, 105, 70], [100, 120, 115, 90], [85, 120, 95, 70], [85, 120, 110, 85],
	[95, 105, 80, 45], [110, 120, 105, 60], [95, 110, 90, 45], [85, 110, 100, 85]
];
export const faceLook = (shape: number) => FACE[shape] ?? FACE[0];
export const FACE_LOOKS = FACE.length;
