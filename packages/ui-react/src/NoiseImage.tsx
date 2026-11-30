import { useEffect, useRef, useState } from "react";
import { renderNoiseAvatar } from "@ewanc26/noise-avatar";

export interface NoiseImageProps {
	/** Image URL. When absent, or if it fails to load, a noise canvas is drawn. */
	src?: string | null;
	/** Deterministic seed: the same seed always draws the same noise. */
	seed: string;
	alt?: string;
	className?: string;
	loading?: "lazy" | "eager";
	role?: string;
}

/**
 * An `<img>` when `src` loads, otherwise a `<canvas>` filled with noise keyed
 * on `seed`. Both share the same class string, so layout does not shift.
 */
export function NoiseImage({ src, seed, alt = "", className = "", loading = "lazy", role }: NoiseImageProps) {
	const [failed, setFailed] = useState(false);
	const canvas = useRef<HTMLCanvasElement | null>(null);
	const showImage = Boolean(src) && !failed;

	useEffect(() => {
		if (!showImage && canvas.current) renderNoiseAvatar(canvas.current, seed);
	}, [seed, showImage]);

	if (showImage) {
		return (
			<img
				src={src ?? undefined}
				alt={alt}
				className={className}
				loading={loading}
				role={role}
				onError={() => setFailed(true)}
			/>
		);
	}

	return (
		<canvas
			ref={canvas}
			className={className}
			role={role}
			aria-label={alt || undefined}
			aria-hidden={alt ? undefined : "true"}
		/>
	);
}
