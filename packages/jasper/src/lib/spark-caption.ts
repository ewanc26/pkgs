/**
 * Build the `caption` object of a so.sprk.feed.post record.
 *
 * so.sprk.feed.post#captionRef allows at most 300 graphemes / 3000 bytes of
 * text plus so.sprk.richtext.facet annotations (byte offsets into UTF-8).
 */

/** Grapheme limit of so.sprk.feed.post caption.text */
export const SPARK_CAPTION_MAX_GRAPHEMES = 300;
/** Byte (UTF-8) limit of so.sprk.feed.post caption.text */
export const SPARK_CAPTION_MAX_BYTES = 3000;

export interface SparkFacet {
  index: { byteStart: number; byteEnd: number };
  features: Array<
    | { $type: "so.sprk.richtext.facet#tag"; tag: string }
    | { $type: "so.sprk.richtext.facet#link"; uri: string }
  >;
}

export interface SparkCaption {
  text: string;
  facets?: SparkFacet[];
}

const encoder = new TextEncoder();

function utf8Length(str: string): number {
  return encoder.encode(str).length;
}

function graphemes(text: string): string[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(segmenter.segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

/**
 * Truncate text to the Spark caption limits, ending with "…" when cut.
 */
export function truncateCaption(text: string): string {
  const parts = graphemes(text);
  if (
    parts.length <= SPARK_CAPTION_MAX_GRAPHEMES &&
    utf8Length(text) <= SPARK_CAPTION_MAX_BYTES
  ) {
    return text;
  }

  const ellipsis = "…";
  let out = "";
  let count = 0;
  let bytes = utf8Length(ellipsis);
  for (const g of parts) {
    const len = utf8Length(g);
    if (count + 1 >= SPARK_CAPTION_MAX_GRAPHEMES || bytes + len > SPARK_CAPTION_MAX_BYTES) {
      break;
    }
    out += g;
    count++;
    bytes += len;
  }
  return out.trimEnd() + ellipsis;
}

// Hashtags: '#' at start or after a non-word char, followed by letters/digits/_
// (Unicode-aware, so Cyrillic tags like #привет work). Pure-digit tags are ignored.
const HASHTAG_RE = /(^|[^\p{L}\p{N}_&#])#([\p{L}\p{N}_]*[\p{L}_][\p{L}\p{N}_]*)/gu;
const URL_RE = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]}]/g;

/**
 * Detect hashtag and link facets in caption text.
 */
export function detectFacets(text: string): SparkFacet[] {
  const facets: SparkFacet[] = [];

  for (const match of text.matchAll(HASHTAG_RE)) {
    const tag = match[2];
    if (graphemes(tag).length > 64) continue;
    const start = (match.index ?? 0) + match[1].length;
    const byteStart = utf8Length(text.slice(0, start));
    const byteEnd = byteStart + utf8Length("#" + tag);
    facets.push({
      index: { byteStart, byteEnd },
      features: [{ $type: "so.sprk.richtext.facet#tag", tag }],
    });
  }

  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    const byteStart = utf8Length(text.slice(0, start));
    const byteEnd = byteStart + utf8Length(match[0]);
    facets.push({
      index: { byteStart, byteEnd },
      features: [{ $type: "so.sprk.richtext.facet#link", uri: match[0] }],
    });
  }

  return facets.sort((a, b) => a.index.byteStart - b.index.byteStart);
}

/**
 * Build a Spark caption (truncated text + facets), or undefined if empty.
 */
export function buildSparkCaption(text?: string): SparkCaption | undefined {
  const trimmed = text?.trim();
  if (!trimmed) return undefined;

  const captionText = truncateCaption(trimmed);
  const facets = detectFacets(captionText);
  return facets.length > 0 ? { text: captionText, facets } : { text: captionText };
}
