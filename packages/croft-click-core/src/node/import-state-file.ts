/**
 * File-backed import state store for Node. One JSON file per key.
 */

import fs from 'fs';
import path from 'path';
import type { ImportStateStore } from '../import-state-store.js';

export interface FileImportStoreOptions {
  /** Directory the state files live in. Created on first save. */
  dir: string;
  /** File name for a key. Defaults to the key with `.json` appended. */
  fileName?: (key: string) => string;
  /** Called when a save fails. Saves are best-effort, so the default is silent. */
  onError?: (error: Error) => void;
}

export function fileImportStore<S>(options: FileImportStoreOptions): ImportStateStore<S> {
  const fileFor = (key: string) =>
    path.join(options.dir, options.fileName ? options.fileName(key) : `${key}.json`);

  return {
    load(key) {
      const file = fileFor(key);
      if (!fs.existsSync(file)) return null;
      try {
        return JSON.parse(fs.readFileSync(file, 'utf-8')) as S;
      } catch {
        return null;
      }
    },
    save(key, state) {
      try {
        fs.mkdirSync(options.dir, { recursive: true });
        fs.writeFileSync(fileFor(key), JSON.stringify(state, null, 2), 'utf-8');
      } catch (error) {
        options.onError?.(error as Error);
      }
    },
    clear(key) {
      fs.rmSync(fileFor(key), { force: true });
    },
    list() {
      if (!fs.existsSync(options.dir)) return [];
      const states: S[] = [];
      for (const file of fs.readdirSync(options.dir)) {
        if (!file.endsWith('.json')) continue;
        try {
          states.push(JSON.parse(fs.readFileSync(path.join(options.dir, file), 'utf-8')) as S);
        } catch {
          // Skip unreadable files.
        }
      }
      return states;
    },
  };
}
