/**
 * Image utilities using sharp
 * Handles image loading, dimension extraction, and validation
 */
import sharp from "sharp";
import type { GrainAspectRatio } from "../core/types.js";
import { config } from "../core/config.js";
import { log } from "../utils/logger.js";
import { calculateAspectRatio } from "./browser-image-utils.js";
export { calculateAspectRatio };

/**
 * Image info after processing
 */
export interface ProcessedImage {
  /** Original buffer */
  original: Uint8Array;
  /** Processed buffer (resized/optimize if needed) */
  processed: Uint8Array;
  /** Image dimensions */
  dimensions: { width: number; height: number };
  /** Aspect ratio */
  aspectRatio: GrainAspectRatio;
  /** MIME type */
  mimeType: string;
  /** Size in bytes */
  size: number;
  /** Whether image was resized */
  wasResized: boolean;
}

/**
 * Get image dimensions from a buffer
 */
export async function getImageDimensions(
  buffer: Uint8Array,
): Promise<{ width: number; height: number }> {
  const metadata = await sharp(buffer).metadata();
  return {
    width: metadata.width || 1,
    height: metadata.height || 1,
  };
}


/**
 * Get MIME type from image buffer
 */
export async function getMimeType(buffer: Uint8Array): Promise<string> {
  const metadata = await sharp(buffer).metadata();
  const format = metadata.format;

  switch (format) {
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    default:
      return "image/jpeg"; // Default fallback
  }
}

/**
 * Check if image needs resizing (exceeds size limit)
 */
export function needsResizing(
  buffer: Uint8Array,
  maxSizeBytes?: number,
): boolean {
  return buffer.length > (maxSizeBytes ?? config.MAX_IMAGE_SIZE);
}

/**
 * Resize image to fit within size limit while maintaining aspect ratio
 */
export async function resizeImageToFitLimit(
  buffer: Uint8Array,
  maxSizeBytes?: number,
): Promise<{ buffer: Uint8Array; wasResized: boolean }> {
  const limit = maxSizeBytes ?? config.MAX_IMAGE_SIZE;
  // Already within limit
  if (buffer.length <= limit) {
    return { buffer, wasResized: false };
  }

  log.debug(
    `Image size ${buffer.length} bytes exceeds limit ${limit}, resizing...`,
  );

  // Get current dimensions
  const metadata = await sharp(buffer).metadata();
  const currentWidth = metadata.width || 1000;

  // Try reducing dimensions progressively
  let scale = 0.9;
  let result = buffer;
  let attempts = 0;
  const maxAttempts = 10;

  while (result.length > limit && attempts < maxAttempts) {
    const newWidth = Math.floor(currentWidth * scale);
    result = await sharp(buffer)
      .resize(newWidth)
      .jpeg({ quality: 85 })
      .toBuffer();

    scale *= 0.9;
    attempts++;
  }

  if (result.length > limit) {
    // If still too large, use aggressive compression
    result = await sharp(buffer).resize(500).jpeg({ quality: 70 }).toBuffer();
  }

  log.debug(
    `Resized image from ${buffer.length} to ${result.length} bytes (attempts: ${attempts})`,
  );

  return { buffer: result, wasResized: true };
}

/**
 * Process an image for upload to Grain
 */
export async function processImage(
  buffer: Uint8Array,
  maxSizeBytes?: number,
): Promise<ProcessedImage> {
  // Get original dimensions
  const dimensions = await getImageDimensions(buffer);
  const aspectRatio = calculateAspectRatio(dimensions.width, dimensions.height);

  // Resize if needed
  const { buffer: processed, wasResized } = await resizeImageToFitLimit(
    buffer,
    maxSizeBytes,
  );
  const mimeType = await getMimeType(processed);

  // Get final dimensions after resizing
  let finalDimensions = dimensions;
  if (wasResized) {
    finalDimensions = await getImageDimensions(processed);
  }

  return {
    original: buffer,
    processed,
    dimensions: finalDimensions,
    aspectRatio: wasResized
      ? calculateAspectRatio(finalDimensions.width, finalDimensions.height)
      : aspectRatio,
    mimeType,
    size: processed.length,
    wasResized,
  };
}

/**
 * Validate an image buffer
 */
export async function validateImage(
  buffer: Uint8Array,
): Promise<{ valid: boolean; error?: string }> {
  try {
    const metadata = await sharp(buffer).metadata();

    if (!metadata.width || !metadata.height) {
      return { valid: false, error: "Unable to determine image dimensions" };
    }

    if (metadata.width < 1 || metadata.height < 1) {
      return { valid: false, error: "Invalid image dimensions" };
    }

    // Check format
    const supportedFormats = ["jpeg", "png", "webp", "gif"];
    if (!metadata.format || !supportedFormats.includes(metadata.format)) {
      return {
        valid: false,
        error: `Unsupported image format: ${metadata.format}`,
      };
    }

    return { valid: true };
  } catch (error) {
    return {
      valid: false,
      error: `Invalid image: ${(error as Error).message}`,
    };
  }
}

/**
 * Get video dimensions from an MP4 buffer
 *
 * Reads the first track header (tkhd) box that has a size, as sound tracks have
 * none, turned as its matrix says. Falls back to 16:9 if parsing fails.
 */
export async function getVideoDimensions(
  buffer: Uint8Array,
): Promise<{ width: number; height: number }> {
  try {
    const view = new DataView(
      buffer.buffer,
      buffer.byteOffset,
      buffer.byteLength,
    );

    // Search for 'tkhd' box type (0x746B6864)
    for (let i = 0; i < buffer.length - 8; i++) {
      if (view.getUint32(i + 4) !== 0x746b6864) continue;

      // Media data can spell "tkhd" too: a real header's size fits its version.
      const version = view.getUint8(i + 8);
      if (version > 1 || view.getUint32(i) !== (version === 0 ? 92 : 104)) continue;

      // The matrix follows the box header, version and flags, times, track id,
      // duration, layer and volume. Version 1 has wider times and duration.
      const matrix = i + (version === 0 ? 48 : 60);
      if (matrix + 44 > buffer.length) continue;

      // Width and height follow the matrix, as 16.16 fixed point.
      const width = view.getUint32(matrix + 36) >>> 16;
      const height = view.getUint32(matrix + 40) >>> 16;
      if (width === 0 || height === 0) continue;

      // A quarter turn has the shear terms (b and c) and no scale ones (a and d).
      const [a, b, c, d] = [0, 4, 12, 16].map((at) => view.getInt32(matrix + at));
      const turned = a === 0 && d === 0 && b !== 0 && c !== 0;
      return turned ? { width: height, height: width } : { width, height };
    }
  } catch {
    // Parsing failed, use fallback
  }

  // Fallback: assume 16:9 at 1080p
  log.warn("Could not determine video dimensions, assuming 1920x1080");
  return { width: 1920, height: 1080 };
}
