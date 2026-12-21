/** Reading colours from a texture as graphics hardware does: between texels, and from smaller copies when drawn small. */

export interface Image {
	width: number;
	height: number;
	/** Channels per texel. */
	channels: number;
	pixels: Uint8Array | Float32Array;
}

/**
 * The image followed by copies at half the size each time, `count` in all. The face library
 * stores its own; averaging the full-size image gives the same picture to about one part in 255.
 */
export function halvings(image: Image, count = 1): Image[] {
	const levels = [image];
	while (levels.length < count) {
		const from = levels[levels.length - 1];
		const { channels, pixels } = from;
		const [width, height] = [Math.max(1, from.width >> 1), Math.max(1, from.height >> 1)];
		const out = new Float32Array(width * height * channels);
		const [right, down] = [from.width > 1 ? channels : 0, from.height > 1 ? from.width * channels : 0];
		const [stepX, stepY] = [from.width > 1 ? 2 : 1, from.height > 1 ? 2 : 1];
		for (let y = 0; y < height; y++) {
			for (let x = 0; x < width; x++) {
				const at = (y * stepY * from.width + x * stepX) * channels;
				for (let k = 0; k < channels; k++) out[(y * width + x) * channels + k] = (pixels[at + k] + pixels[at + right + k] + pixels[at + down + k] + pixels[at + right + down + k]) / 4;
			}
		}
		levels.push({ width, height, channels, pixels: out });
	}
	return levels;
}

/** Folds a texel number back and forth into the image. */
const mirror = (at: number, count: number): number => {
	const turn = ((at % (2 * count)) + 2 * count) % (2 * count);
	return turn < count ? turn : 2 * count - 1 - turn;
};

function addSample({ width, height, channels, pixels }: Image, u: number, v: number, weight: number, out: number[]): void {
	const [x, y] = [u * width - 0.5, v * height - 0.5];
	const [x0, y0] = [Math.floor(x), Math.floor(y)];
	const [fx, fy] = [x - x0, y - y0];
	const [left, right] = [mirror(x0, width), mirror(x0 + 1, width)];
	const [above, below] = [mirror(y0, height) * width, mirror(y0 + 1, height) * width];
	for (let k = 0; k < channels; k++) {
		const upper = pixels[(above + left) * channels + k] * (1 - fx) + pixels[(above + right) * channels + k] * fx;
		const lower = pixels[(below + left) * channels + k] * (1 - fx) + pixels[(below + right) * channels + k] * fx;
		out[k] += ((upper * (1 - fy) + lower * fy) / 255) * weight;
	}
}

/**
 * Reads a colour, 0-1 per channel. The image repeats as mirror images outside 0-1.
 * `shrink` is how many of the image's texels one pixel spans; above 1, the two nearest smaller copies are mixed.
 */
export function sample(levels: readonly Image[], u: number, v: number, shrink: number, out: number[]): void {
	out.fill(0);
	const level = Math.max(0, Math.min(levels.length - 1, Math.log2(shrink)));
	const lower = Math.floor(level);
	addSample(levels[lower], u, v, 1 - level + lower, out);
	if (level > lower) addSample(levels[lower + 1], u, v, level - lower, out);
}
