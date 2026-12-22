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
