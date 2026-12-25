/**
 * What of an Instagram post Spark can hold, by Spark's published lexicons. A
 * post goes in whole or not at all, so anything that will not fit is an error.
 */

import type { ParsedPost, SparkAspectRatio } from "../core/types.js";
import { getImageDimensionsBrowser } from "./browser-image-utils.js";

const MAX_IMAGES = 12;
const MAX_IMAGE_BYTES = 5_242_880;
const MAX_VIDEO_BYTES = 314_572_800;

export interface SparkImage {
  data: Uint8Array;
  mimeType: string;
  size: number;
  alt: string;
  aspectRatio?: SparkAspectRatio;
}

export type SparkMedia =
  | { kind: "images"; images: SparkImage[] }
  | { kind: "video"; data: Blob };

const ascii = (data: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...data.subarray(from, to));

/** The image type the bytes say they are, or undefined for anything else. */
function imageType(data: Uint8Array): string | undefined {
  if (data[0] === 0xff && data[1] === 0xd8) return "image/jpeg";
  if (data[0] === 0x89 && ascii(data, 1, 4) === "PNG") return "image/png";
  if (ascii(data, 0, 3) === "GIF") return "image/gif";
  if (ascii(data, 0, 4) === "RIFF" && ascii(data, 8, 12) === "WEBP") return "image/webp";
  return undefined;
}

/** Spark takes MP4 only; QuickTime files share the layout but not the brand. */
function isMp4(data: Uint8Array): boolean {
  return ascii(data, 4, 8) === "ftyp" && ascii(data, 8, 12) !== "qt  ";
}

/** The rules that need no media bytes, so a refused post is never read. */
export function checkSparkShape(post: ParsedPost): void {
  const count = post.media.length;
  if (post.isStory && count !== 1) {
    throw new Error("A Spark story holds one photo or video.");
  }
  if (post.media.some((media) => media.type === "video")) {
    if (count !== 1) throw new Error("A Spark post holds one video, or photos, not both.");
  } else if (count > MAX_IMAGES) {
    throw new Error(`A Spark post holds at most ${MAX_IMAGES} photos; this one has ${count}.`);
  }
}

export async function readSparkMedia(
  post: ParsedPost,
  alt: string,
  measure: (data: Uint8Array) => Promise<SparkAspectRatio> = getImageDimensionsBrowser,
): Promise<SparkMedia> {
  const found = post.media.map((media) => {
    if (!media.data) throw new Error(`Media missing: ${media.originalUri}`);
    return { ...media, data: media.data };
  });
  checkSparkShape(post);

  if (found.some((media) => media.type === "video")) {
    const { data } = found[0]!;
    if (data.size > MAX_VIDEO_BYTES) throw new Error("The video is over Spark's 300 MB limit.");
    if (!isMp4(new Uint8Array(await data.slice(0, 12).arrayBuffer()))) {
      throw new Error("Spark takes MP4 video only.");
    }
    return { kind: "video", data };
  }

  const images: SparkImage[] = [];
  for (const media of found) {
    if (media.data.size > MAX_IMAGE_BYTES) throw new Error("A photo is over Spark's 5 MB limit.");
    const data = new Uint8Array(await media.data.arrayBuffer());
    const mimeType = imageType(data);
    if (!mimeType) throw new Error(`Not a JPEG, PNG, GIF or WebP photo: ${media.originalUri}`);
    images.push({
      data,
      mimeType,
      size: data.length,
      alt,
      aspectRatio: await measure(data),
    });
  }
  return { kind: "images", images };
}
