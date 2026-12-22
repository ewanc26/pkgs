/**
 * The colours behind each palette index, as #rrggbb.
 *
 * Read off the maintainer's local reference renderer: one export per index, taking the
 * material colour of the part or the flat colour of the mask. See docs/mask.md.
 */
export const SKIN_COLOURS = ['#ffd3ad', '#ffb66b', '#de7942', '#ffaa8c', '#ad5129', '#632c18'] as const;
/** Hair, eyebrows, beard and mustache. */
export const HAIR_COLOURS = ['#1e1a18', '#402010', '#5c180a', '#7c3a14', '#787880', '#4e3e10', '#885818', '#d0a04a'] as const;
export const EYE_COLOURS = ['#000000', '#6c7070', '#663c2c', '#605e30', '#4654a8', '#387058'] as const;
/** The lower lip, or the only lip colour. */
export const MOUTH_COLOURS = ['#d85208', '#f00c08', '#f54848', '#f09a74', '#8c5040'] as const;
export const UPPER_LIP_COLOURS = ['#823018', '#780c0c', '#882028', '#dc7850', '#461e0a'] as const;
export const GLASSES_COLOURS = ['#181818', '#603810', '#a81008', '#203068', '#a86000', '#787068'] as const;
/** Clothes and hats. */
export const FAVOURITE_COLOURS = [
	'#d21e14', '#ff6e19', '#ffd820', '#78d220', '#007830', '#0a48b4', '#3caade', '#f55a7d', '#7328ad', '#483818', '#e0e0e0', '#181814'
] as const;
export const MOLE_COLOUR = '#120f0f';
