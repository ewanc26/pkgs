/**
 * Storage for resumable imports, independent of environment.
 *
 * An app stores its own state shape `S` under a string key (usually derived
 * from the input). Node apps use the file store from `@ewanc26/croft-click-core/node`;
 * browser apps can supply their own store (for example over `sessionStorage`).
 */

export interface ImportStateStore<S> {
  /** The saved state for `key`, or null if there is none. */
  load(key: string): S | null;
  /** Save `state` under `key`, replacing any earlier state. */
  save(key: string, state: S): void;
  /** Remove the state for `key`. Does nothing if there is none. */
  clear(key: string): void;
  /** Every saved state. Used for listing. */
  list(): S[];
}

/** An in-memory store. Useful for tests and for environments without storage. */
export function memoryImportStore<S>(): ImportStateStore<S> {
  const entries = new Map<string, S>();
  return {
    load: (key) => entries.get(key) ?? null,
    save: (key, state) => {
      entries.set(key, state);
    },
    clear: (key) => {
      entries.delete(key);
    },
    list: () => [...entries.values()],
  };
}
