/**
 * ListenBrainz JSON — CLI wrapper.
 * Re-exports the environment-agnostic core and adds a Node.js fs loader.
 */

import * as fs from 'fs';
import * as path from 'path';
import type { PlayRecord } from '../types.js';
import type { ListenBrainzRecord, ListenBrainzFetchOptions } from '@ewanc26/croft-click-core';
import {
  parseListenBrainzJsonContent,
  parseListenBrainzJsonContents,
  parseListenBrainzArchive,
  isListenBrainzDataFile,
  convertListenBrainzToPlayRecord as coreConvert,
  fetchListenBrainzListens,
} from '@ewanc26/croft-click-core';
import { VERSION } from '../config.js';
import { getMalachiteStateDir } from '../utils/platform.js';

export { parseListenBrainzJsonContent };
export type { ListenBrainzRecord };

const CLI_AGENT = `malachite/v${VERSION}`;

/** Recursively collect every file under `dir` that could hold listens. */
function collectDataFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...collectDataFiles(full));
    } else if (entry.isFile() && isListenBrainzDataFile(entry.name)) {
      found.push(full);
    }
  }
  // Chronological rather than filesystem order, so progress output reads well.
  return found.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/**
 * Read a ListenBrainz export from disk and return parsed listens.
 *
 * A current export is a `.zip` containing `listens/<year>/<month>.jsonl`, so
 * the path may be any of:
 *   - the downloaded `.zip`
 *   - the unpacked export directory (walked recursively)
 *   - a single `.json`/`.jsonl` file
 *
 * File contents may be a plain array, `{ listens: [...] }`,
 * `{ payload: { listens: [...] } }`, or newline-delimited JSON — see
 * parseListenBrainzJsonContent for details.
 */
export function parseListenBrainzJson(inputPath: string): ListenBrainzRecord[] {
  console.log(`Reading ListenBrainz export: ${inputPath}`);

  let records: ListenBrainzRecord[];

  if (fs.statSync(inputPath).isDirectory()) {
    const files = collectDataFiles(inputPath);
    if (files.length === 0) {
      throw new Error(`No .json or .jsonl files found under ${inputPath}`);
    }
    console.log(`  Found ${files.length} export file(s)`);
    records = parseListenBrainzJsonContents(files.map((f) => fs.readFileSync(f, 'utf-8')));
  } else if (inputPath.toLowerCase().endsWith('.zip')) {
    records = parseListenBrainzArchive(new Uint8Array(fs.readFileSync(inputPath)));
  } else {
    records = parseListenBrainzJsonContent(fs.readFileSync(inputPath, 'utf-8'));
  }

  console.log(`✓ Parsed ${records.length} valid listen record(s)\n`);
  return records;
}

/**
 * Fetch a user's listens from the ListenBrainz API and write them to a file in
 * the same newline-delimited JSON layout as a ListenBrainz export. That lets
 * the fetch flow through the exact `--input` path a downloaded export uses, and
 * keeps import state keyed on a stable path per user (see #193).
 *
 * The token is used for the request only; it is never written to this file.
 */
/** Where a ListenBrainz fetch saves its listens. Only malachite writes here. */
export function listenBrainzSnapshotDir(): string {
  return path.join(getMalachiteStateDir(), 'listenbrainz');
}

/** Whether `file` is a snapshot saved by a ListenBrainz fetch. */
export function isListenBrainzSnapshot(file: string): boolean {
  const resolved = path.resolve(file);
  return path.dirname(resolved) === listenBrainzSnapshotDir() && resolved.endsWith('.jsonl');
}

export interface ListenBrainzSnapshotOptions extends ListenBrainzFetchOptions {
  /** Called once, when listens were left out because they could not be read. */
  onDropped?: (count: number) => void;
}

export async function fetchListenBrainzToFile(
  token: string,
  options?: ListenBrainzSnapshotOptions,
): Promise<string> {
  const { username, records, dropped } = await fetchListenBrainzListens(token, options);
  const dir = listenBrainzSnapshotDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  // One file per account, so the import state keyed on this path still matches
  // after a restart, and a killed run's file is overwritten, not piled up. That
  // also bounds stale snapshots to one per account.
  const filePath = path.join(dir, `${username.replace(/[^a-z0-9_-]/gi, '_')}.jsonl`);
  // The listening history is private. Write a fresh file created at 0600 and
  // rename it over the snapshot, so an older world-readable file is never written through.
  // The temp name is per process, so two runs for one account never unlink each other's file.
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.rmSync(tmp, { force: true });
  fs.writeFileSync(tmp, records.map((r) => JSON.stringify(r)).join('\n') + '\n', { encoding: 'utf-8', mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, filePath);
  if (dropped > 0) options?.onDropped?.(dropped);
  return filePath;
}

/**
 * Convert a parsed ListenBrainz record to an ATProto play record.
 */
export function convertListenBrainzToPlayRecord(
  record: ListenBrainzRecord,
  _configOrUnused?: unknown,
  _debug?: boolean
): PlayRecord | null {
  return coreConvert(record, CLI_AGENT);
}
