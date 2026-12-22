/** Turns triangles into pixels, the way graphics hardware does: a pixel is covered when its centre is. */

export interface Camera {
	/** Distance in front of the head's origin, looking straight back at it. */
	distance: number;
	/** Height of both the camera and the point it looks at. */
	height: number;
	/** Half the height of the picture, at distance 1. */
	spread: number;
}

/**
 * Receives a covered pixel, its triangle's corners, and how much each corner weighs there
 * once perspective is accounted for. `depth` grows towards the camera.
 */
export type Visit = (pixel: number, a: number, b: number, c: number, depth: number, wa: number, wb: number, wc: number) => void;

export interface RasterOptions {
	/** Draw triangles that face away too. */
	bothSides?: boolean;
	/** Filled before each visit with the three weights one pixel right, then one pixel down. */
	steps?: Float64Array;
}

/** Calls `visit` for every pixel each triangle covers. */
export function rasterise(positions: Float32Array, indices: Uint16Array, camera: Camera, size: number, { bothSides = false, steps }: RasterOptions, visit: Visit): void {
	const count = positions.length / 3;
	const x = new Float64Array(count);
	const y = new Float64Array(count);
	const near = new Float64Array(count);
	for (let v = 0; v < count; v++) {
		near[v] = 1 / (camera.distance - positions[v * 3 + 2]);
		x[v] = snap(((positions[v * 3] * near[v]) / camera.spread + 1) * 0.5 * size);
		y[v] = snap((1 - ((positions[v * 3 + 1] - camera.height) * near[v]) / camera.spread) * 0.5 * size);
	}
	for (let i = 0; i < indices.length; i += 3) {
		const a = indices[i];
		let [b, c] = [indices[i + 1], indices[i + 2]];
		let area = (x[b] - x[a]) * (y[c] - y[a]) - (y[b] - y[a]) * (x[c] - x[a]);
		// Front faces run anticlockwise, which is a negative area with y pointing down.
		if (area === 0 || (area > 0 && !bothSides)) continue;
		if (area < 0) {
			[b, c] = [c, b];
			area = -area;
		}
		const top = Math.max(0, Math.ceil(Math.min(y[a], y[b], y[c]) - 0.5));
		const bottom = Math.min(size - 1, Math.floor(Math.max(y[a], y[b], y[c]) - 0.5));
		const left = Math.max(0, Math.ceil(Math.min(x[a], x[b], x[c]) - 0.5));
		const right = Math.min(size - 1, Math.floor(Math.max(x[a], x[b], x[c]) - 0.5));
		const [ownsA, ownsB, ownsC] = [owns(x, y, b, c), owns(x, y, c, a), owns(x, y, a, b)];
		for (let py = top; py <= bottom; py++) {
			for (let px = left; px <= right; px++) {
				const ea = edge(x, y, b, c, px + 0.5, py + 0.5);
				const eb = edge(x, y, c, a, px + 0.5, py + 0.5);
				const ec = edge(x, y, a, b, px + 0.5, py + 0.5);
				if (ea < 0 || eb < 0 || ec < 0) continue;
				if ((ea === 0 && !ownsA) || (eb === 0 && !ownsB) || (ec === 0 && !ownsC)) continue;
				const [na, nb, nc] = [(ea / area) * near[a], (eb / area) * near[b], (ec / area) * near[c]];
				const depth = na + nb + nc;
				if (steps) {
					for (let k = 0; k < 2; k++) {
						const [qx, qy] = [px + 1.5 - k, py + 0.5 + k];
						const [ma, mb, mc] = [edge(x, y, b, c, qx, qy) * near[a], edge(x, y, c, a, qx, qy) * near[b], edge(x, y, a, b, qx, qy) * near[c]];
						const sum = ma + mb + mc;
						steps[k * 3] = ma / sum;
						steps[k * 3 + 1] = mb / sum;
						steps[k * 3 + 2] = mc / sum;
					}
				}
				visit(py * size + px, a, b, c, depth, na / depth, nb / depth, nc / depth);
			}
		}
	}
}

/** Corners land on a 1/256 pixel grid, so neighbouring triangles agree exactly on their shared edge. */
const snap = (v: number): number => Math.round(v * 256) / 256;

const edge = (x: Float64Array, y: Float64Array, from: number, to: number, px: number, py: number): number =>
	(x[to] - x[from]) * (py - y[from]) - (y[to] - y[from]) * (px - x[from]);

/** Whether a pixel exactly on this edge belongs to the triangle: true for top and left edges only. */
const owns = (x: Float64Array, y: Float64Array, from: number, to: number): boolean => y[to] < y[from] || (y[to] === y[from] && x[to] > x[from]);
