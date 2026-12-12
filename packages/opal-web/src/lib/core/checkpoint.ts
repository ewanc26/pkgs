/**
 * Import checkpoint: which posts an import has already published, kept in
 * localStorage so a reopened tab resumes instead of starting again (#123).
 *
 * A checkpoint only applies to the same account and the same post list, so a
 * different export never skips posts it did not publish.
 */

import type { MicroblogPost } from "@ewanc26/opal";

const KEY = "opal:import-checkpoint";

export interface PublishedRef {
  uri: string;
  cid: string;
}

interface StoredCheckpoint {
  did: string;
  fingerprint: string;
  published: Record<string, PublishedRef>;
}

/** FNV-1a over the post ids, so one export matches its own checkpoint only. */
function fingerprintOf(posts: MicroblogPost[]): string {
  let hash = 0x811c9dc5;
  for (const post of posts) {
    for (let i = 0; i < post.originalId.length; i++) {
      hash ^= post.originalId.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    hash ^= 0x0a;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${posts.length}:${hash.toString(16)}`;
}

function read(): StoredCheckpoint | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as StoredCheckpoint) : null;
  } catch {
    return null;
  }
}

/** Posts an earlier run of this same import already published, by originalId. */
export function loadCheckpoint(
  did: string,
  posts: MicroblogPost[],
): Map<string, PublishedRef> {
  const stored = read();
  if (
    !stored ||
    stored.did !== did ||
    stored.fingerprint !== fingerprintOf(posts)
  ) {
    return new Map();
  }
  return new Map(Object.entries(stored.published));
}

/** Save the published posts. Returns false if the browser refused the write. */
export function saveCheckpoint(
  did: string,
  posts: MicroblogPost[],
  published: ReadonlyMap<string, PublishedRef>,
): boolean {
  try {
    const record: StoredCheckpoint = {
      did,
      fingerprint: fingerprintOf(posts),
      published: Object.fromEntries(published),
    };
    localStorage.setItem(KEY, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}
