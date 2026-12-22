export {
	FFRA_MAGIC,
	SHAPE_COUNT,
	TEXTURE_COUNT,
	inflateRecord,
	readArchive,
	textureTrailer,
	type Archive,
	type ArchiveHeader,
	type ArchiveRecord,
	type ArchiveResult,
	type TextureTrailer
} from './archive.js';
export { detile2dThin1, microTileIndex, type DetileOptions } from './detile.js';
export {
	decodeTexture,
	textureLayout,
	toRgba,
	type DecodedTexture,
	type TextureLayout
} from './texture.js';
export { parseShape, type Shape, type ShapeResult } from './shape.js';
export { MOLE_TEXTURE, textureIndex, type TexturePart } from './parts.js';
export { colourLayers, tintMask, type LayerColours, type Rgb } from './layers.js';
export { FACE_CENTRE_X, FRAME_SIZE, SPACING_STEP, featureOriginSpacing, featureOriginY, featureScale, type PlacedPart } from './placement.js';
export { eyeRotationOffset } from './eye-rotation.js';
export { composeMask, composeQuads, maskQuads, type MaskImage, type MaskPart, type MaskQuad } from './mask.js';
export {
	EYE_COLOURS,
	FAVOURITE_COLOURS,
	GLASSES_COLOURS,
	HAIR_COLOURS,
	MOUTH_COLOURS,
	SKIN_COLOURS,
	UPPER_LIP_COLOURS
} from '../data/palette.js';
export { buildHead, headParts, type HeadMesh, type HeadPart, type HeadPartName } from './head.js';
export { composeFace, type FaceImage } from './face.js';
export { EXPRESSIONS, type ExpressionLook } from '../data/expressions.js';
export { CAMERAS, drawHead, type Camera, type HeadPicture, type HeadPictureOptions } from './picture.js';
