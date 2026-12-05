/**
 * Apple Music library, as an optional companion to the Play Activity CSV: many
 * rows lack a track length, and current exports have no artist at all. The
 * library knows each track's length, album and artist.
 *
 * Two formats are accepted:
 * - `Library.xml` (an XML property list) exported from Music/iTunes;
 * - `Apple Music Library Tracks.json` from the Apple data-privacy export,
 *   either unpacked or still inside its `.json.zip`.
 */

import * as fs from "fs";
import type { AppleMusicRecord } from "@ewanc26/croft-click-core";
import { extractTextEntries, isZipArchive } from "@ewanc26/croft-click-core";

export interface AppleLibraryTrack {
  name: string;
  artist?: string;
  album?: string;
  durationMs?: number;
}

type PlistDict = { [key: string]: PlistValue };
type PlistValue =
  | string
  | number
  | boolean
  | PlistValue[]
  | PlistDict
  | undefined;

const TOKEN = /<(\/?)([a-zA-Z]+)\s*(\/?)>([^<]*)/g;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decode(text: string): string {
  return text.replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g,
    (whole, body: string) => {
      if (body[0] === "#") {
        const code =
          body[1] === "x"
            ? parseInt(body.slice(2), 16)
            : parseInt(body.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
      }
      return ENTITIES[body] ?? whole;
    },
  );
}

function parsePlist(xml: string): PlistValue {
  type Frame = { dict?: PlistDict; array?: PlistValue[]; key?: string };
  const stack: Frame[] = [];
  let root: PlistValue;

  const attach = (value: PlistValue) => {
    const top = stack[stack.length - 1];
    if (!top) root = value;
    else if (top.array) top.array.push(value);
    else if (top.dict && top.key !== undefined) {
      top.dict[top.key] = value;
      top.key = undefined;
    }
  };

  for (const match of xml.matchAll(TOKEN)) {
    const [, closing, tag, selfClosing, rawText] = match;
    if (closing) {
      if (tag === "dict" || tag === "array") {
        const frame = stack.pop()!;
        attach(frame.dict ?? frame.array);
      }
      continue;
    }
    const text = decode(rawText);
    switch (tag) {
      case "dict":
        if (selfClosing) attach({});
        else stack.push({ dict: {} });
        break;
      case "array":
        if (selfClosing) attach([]);
        else stack.push({ array: [] });
        break;
      case "key":
        stack[stack.length - 1].key = text;
        break;
      case "string":
      case "date":
      case "data":
        attach(text);
        break;
      case "integer":
      case "real":
        attach(Number(text));
        break;
      case "true":
        attach(true);
        break;
      case "false":
        attach(false);
        break;
    }
  }
  return root;
}

const isDict = (v: PlistValue): v is PlistDict =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const text = (v: PlistValue): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

export function parseAppleLibraryContent(xml: string): AppleLibraryTrack[] {
  const root = parsePlist(xml);
  const tracks = isDict(root) ? root.Tracks : undefined;
  if (!isDict(tracks)) return [];

  const out: AppleLibraryTrack[] = [];
  for (const track of Object.values(tracks)) {
    if (!isDict(track)) continue;
    const name = text(track.Name);
    if (!name) continue;
    const totalTime = track["Total Time"];
    out.push({
      name,
      artist: text(track.Artist),
      album: text(track.Album),
      durationMs:
        typeof totalTime === "number" && totalTime > 0 ? totalTime : undefined,
    });
  }
  return out;
}

/**
 * Parse `Apple Music Library Tracks.json` from the data-privacy export: an
 * array of tracks with `Title`, `Artist`, `Album` and `Track Duration` (ms).
 */
export function parseAppleLibraryJsonContent(json: string): AppleLibraryTrack[] {
  const root: unknown = JSON.parse(json);
  if (!Array.isArray(root)) return [];

  const out: AppleLibraryTrack[] = [];
  for (const entry of root) {
    if (typeof entry !== "object" || entry === null) continue;
    const track = entry as Record<string, unknown>;
    const contentType = track["Content Type"];
    if (typeof contentType === "string" && contentType !== "Song") continue;
    const name = typeof track.Title === "string" ? track.Title.trim() : "";
    if (!name) continue;
    const duration = track["Track Duration"];
    out.push({
      name,
      artist: typeof track.Artist === "string" && track.Artist.trim() ? track.Artist.trim() : undefined,
      album: typeof track.Album === "string" && track.Album.trim() ? track.Album.trim() : undefined,
      durationMs: typeof duration === "number" && duration > 0 ? duration : undefined,
    });
  }
  return out;
}

/** Parse either library format, telling them apart by content. */
export function parseAppleLibraryText(text: string): AppleLibraryTrack[] {
  const content = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const first = content.trimStart()[0];
  return first === "[" || first === "{"
    ? parseAppleLibraryJsonContent(content)
    : parseAppleLibraryContent(content);
}

/**
 * Read a library file: `Library.xml`, `Apple Music Library Tracks.json`, or the
 * `.json.zip` Apple ships it in.
 */
export function parseAppleLibraryFile(filePath: string): AppleLibraryTrack[] {
  const bytes = fs.readFileSync(filePath);
  if (!isZipArchive(bytes)) return parseAppleLibraryText(bytes.toString("utf-8"));

  const [entry] = extractTextEntries(
    bytes,
    (name) => !name.startsWith("__MACOSX/") && /\.(json|xml)$/i.test(name),
  );
  if (!entry) {
    throw new Error(`No .json or .xml library file found inside ${filePath}`);
  }
  return parseAppleLibraryText(entry.text);
}

/** @deprecated Use {@link parseAppleLibraryFile}, which also reads the JSON export. */
export function parseAppleLibraryXml(filePath: string): AppleLibraryTrack[] {
  return parseAppleLibraryFile(filePath);
}

/** Mirrors croft-click-core's title normalisation so Play Activity titles line up. */
function titleKey(title: string): string {
  return title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s*\([^)]*\)$/g, "")
    .replace(/\s*-\s*(single|ep)$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Library and Play Activity lengths of the same recording differ by a few ms. */
const DURATION_TOLERANCE_MS = 2_000;

const artistKey = (artist: string) =>
  artist.normalize("NFKC").toLowerCase().trim();

const firstFilled = (
  row: AppleMusicRecord,
  columns: string[],
): string | undefined => {
  for (const column of columns) {
    const value = (row as Record<string, string | undefined>)[column]?.trim();
    if (value) return value;
  }
  return undefined;
};

/**
 * Fill missing duration, album and artist on Play Activity rows from the
 * library. A row is only matched when exactly one library track fits, so a
 * title shared by several tracks never gets another track's length. The
 * row's own length picks between same-titled tracks, and when the artist is
 * being inferred from the title alone, a track of a different length is
 * treated as another recording and left alone.
 *
 * `artistLookup` (the Daily Tracks title → artist map) outranks the library's
 * artist: the privacy-export library often spells artists in Latin script
 * ("Rachmaninoff" for "Рахманинов"), which would no longer match the same
 * listen already imported from Last.fm.
 */
export function backfillAppleRecords(
  records: AppleMusicRecord[],
  tracks: AppleLibraryTrack[],
  artistLookup?: Map<string, string>,
): { records: AppleMusicRecord[]; filled: number } {
  const byTitle = new Map<string, AppleLibraryTrack[]>();
  for (const track of tracks) {
    const key = titleKey(track.name);
    const group = byTitle.get(key);
    if (group) group.push(track);
    else byTitle.set(key, [track]);
  }

  let filled = 0;
  const out = records.map((row) => {
    const title = firstFilled(row, ["Content Name", "Song Name"]);
    if (!title) return row;
    const artist =
      firstFilled(row, ["Artist Name", "Container Artist Name"]) ??
      artistLookup?.get(titleKey(title));

    const candidates = byTitle.get(titleKey(title)) ?? [];
    let pool = artist
      ? candidates.filter(
          (c) => !c.artist || artistKey(c.artist) === artistKey(artist),
        )
      : candidates;
    const rowDuration = Number(row["Media Duration In Milliseconds"]);
    const sameLength = (c: AppleLibraryTrack) =>
      c.durationMs !== undefined &&
      Math.abs(c.durationMs - rowDuration) <= DURATION_TOLERANCE_MS;
    if (pool.length > 1 && rowDuration > 0) {
      const timed = pool.filter(sameLength);
      if (timed.length === 1) pool = timed;
    }
    if (pool.length !== 1) return row;
    const match = pool[0];
    if (!artist && rowDuration > 0 && match.durationMs !== undefined && !sameLength(match)) {
      return row;
    }

    const patch: Partial<AppleMusicRecord> = {};
    if (
      !(Number(row["Media Duration In Milliseconds"]) > 0) &&
      match.durationMs
    ) {
      patch["Media Duration In Milliseconds"] = String(match.durationMs);
    }
    if (
      !firstFilled(row, ["Album Name", "Container Album Name"]) &&
      match.album
    ) {
      patch["Album Name"] = match.album;
    }
    if (!artist && match.artist) {
      patch["Artist Name"] = match.artist;
    }
    if (Object.keys(patch).length === 0) return row;

    filled++;
    return { ...row, ...patch };
  });

  return { records: out, filled };
}
