import type { TealScrobble } from "../types.ts";

/**
 * Both streamed CAR reads and the paginated fallback preserve collection/rkey
 * metadata. Collapse only exact legacy/stable migration pairs once every
 * record has reached the browser, then strip the transport-only fields.
 */
export function deduplicateScrobbles(
  scrobbles: TealScrobble[],
): TealScrobble[] {
  const result: TealScrobble[] = [];
  const legacyByKey = new Map<string, number>();

  for (const scrobble of scrobbles) {
    const {
      _tourmalineRecordKey: key,
      _tourmalineCollection: collection,
      ...play
    } = scrobble;
    if (!key || !collection) {
      result.push(play);
      continue;
    }

    if (collection === "legacy") {
      legacyByKey.set(key, result.length);
      result.push(play);
      continue;
    }

    const legacyIndex = legacyByKey.get(key);
    if (
      legacyIndex !== undefined &&
      JSON.stringify(result[legacyIndex]) === JSON.stringify(play)
    ) {
      result[legacyIndex] = play;
    } else {
      result.push(play);
    }
  }

  return result;
}
