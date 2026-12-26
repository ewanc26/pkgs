import type { RelayStore } from "./store";

/** An in-memory `RelayStore` for tests only: it cannot serve the relay. */
export function memoryStore() {
  const values = new Map<string, { value: string; expires: number }>();
  const sets = new Map<string, Map<string, number>>();
  const clock = { now: 1_800_000_000_000 };

  const live = (key: string) => {
    const found = values.get(key);
    if (found && found.expires <= clock.now) values.delete(key);
    return values.get(key);
  };

  const store: RelayStore = {
    async putIfAbsent(key, value, seconds) {
      if (live(key)) return false;
      values.set(key, { value, expires: clock.now + seconds * 1000 });
      return true;
    },
    async get(key) {
      return live(key)?.value ?? null;
    },
    async take(key) {
      const value = live(key)?.value ?? null;
      values.delete(key);
      return value;
    },
    async remove(key) {
      values.delete(key);
    },
    async hit(key, seconds) {
      const count = Number(live(key)?.value ?? 0) + 1;
      values.set(key, {
        value: String(count),
        expires: live(key)?.expires ?? clock.now + seconds * 1000,
      });
      return count;
    },
    async reserve(key, member, now, expires, limit) {
      const set = sets.get(key) ?? new Map<string, number>();
      sets.set(key, set);
      for (const [name, until] of set) if (until <= now) set.delete(name);
      if (set.has(member)) return true;
      if (set.size >= limit) return false;
      set.set(member, expires);
      return true;
    },
  };

  return { store, clock, values, sets };
}
