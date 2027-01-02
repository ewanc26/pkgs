import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStore } from "./memory";
import { putCallback, takeCallback } from "./relay";
import type { RelayStore } from "./store";

const state = "c29tZS1yYW5kb20tc3RhdGUtdmFsdWUtZm9yLXRlc3Rz";
const iss = "https://pds.example.com";
const code = "cod-0123456789abcdef";

let memory: ReturnType<typeof memoryStore>;
beforeEach(() => {
  memory = memoryStore();
});

interface Options {
  body?: unknown;
  headers?: Record<string, string>;
  address?: string;
  store?: RelayStore | undefined;
}

const context = (options: Options, defaults: Record<string, unknown>) => ({
  request: new Request("https://croft.click/xrpc/test", {
    method: "POST",
    headers: options.headers ?? {
      "content-type": "application/json",
      origin: "https://croft.click",
    },
    body:
      typeof options.body === "string"
        ? options.body
        : JSON.stringify(options.body ?? defaults),
  }),
  address: options.address ?? "192.0.2.1",
  store: "store" in options ? options.store : memory.store,
  now: memory.clock.now,
});

const put = (options: Options = {}) =>
  putCallback(context(options, { state, iss, code }));
const take = (options: Options = {}) =>
  takeCallback(context(options, { state }));
const json = async (response: Promise<Response>) => (await response).json();

describe("the relay", () => {
  it("is pending until a deposit, which is handed over once", async () => {
    expect(await json(take())).toEqual({ status: "pending" });
    const deposited = await put();
    expect(deposited.status).toBe(200);
    expect(deposited.headers.get("cache-control")).toBe("no-store");
    expect(deposited.headers.get("access-control-allow-origin")).toBeNull();
    expect(await json(take())).toEqual({ status: "complete", iss, code });
    expect(await json(take())).toEqual({ status: "consumed" });
  });

  it("gives the deposit to only one of two simultaneous reads", async () => {
    await put();
    const statuses = await Promise.all([json(take()), json(take())]);
    expect(statuses.map((body) => body.status).sort()).toEqual([
      "complete",
      "consumed",
    ]);
  });

  it("keeps the first deposit, before and after it is read", async () => {
    await put();
    const second = await put({ body: { state, iss, code: "other" } });
    expect(second.status).toBe(400);
    expect((await second.json()).error).toBe("AlreadyDeposited");
    expect((await json(take())).code).toBe(code);
    expect((await put()).status).toBe(400);
    expect(await json(take())).toEqual({ status: "consumed" });
    expect(
      [...memory.values.keys()].filter((key) => key.includes(":entry:")),
    ).toEqual([]);
  });

  it("forgets an entry after five minutes", async () => {
    await put();
    memory.clock.now += 299_000;
    expect((await json(take())).status).toBe("complete");
    memory.clock.now += 1_000;
    expect(await json(take())).toEqual({ status: "pending" });
    expect((await put()).status).toBe(200);
  });

  it("says AlreadyDeposited even if discarding the loser fails", async () => {
    await put();
    const store = {
      ...memory.store,
      remove: () => Promise.reject(new Error("down")),
    };
    expect((await json(put({ store }))).error).toBe("AlreadyDeposited");
  });

  it("stores neither the state nor the address in a key name", async () => {
    await put();
    const keys = [...memory.values.keys()].join();
    expect(keys).not.toContain(state);
    expect(keys).not.toContain("192.0.2.1");
  });

  it("relays an error reply", async () => {
    const body = {
      state,
      iss,
      error: "access_denied",
      error_description: "No",
    };
    await put({ body });
    expect(await json(take())).toEqual({
      status: "complete",
      iss,
      error: "access_denied",
      error_description: "No",
    });
  });

  it.each([
    ["no state", { iss, code }],
    ["a short state", { state: "x".repeat(15), iss, code }],
    ["a long state", { state: "x".repeat(129), iss, code }],
    ["an http issuer", { state, iss: "http://pds.example.com", code }],
    ["a long issuer", { state, iss: `https://${"a".repeat(248)}`, code }],
    ["a long code", { state, iss, code: "x".repeat(513) }],
    ["a code and an error", { state, iss, code, error: "denied" }],
    ["neither a code nor an error", { state, iss }],
    ["a long error", { state, iss, error: "x".repeat(65) }],
    [
      "a long description",
      { state, iss, error: "x", error_description: "é".repeat(257) },
    ],
    ["a body over 2 KiB", { state, iss, code, padding: "x".repeat(2048) }],
    ["an array", [state]],
    ["text that is not JSON", "{code"],
  ])("refuses %s", async (_name, body) => {
    const response = await put({ body });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "InvalidRequest",
      message: "Invalid request body",
    });
  });

  it("refuses another origin or content type", async () => {
    const type = { "content-type": "application/json" };
    const origin = "https://croft.click";
    for (const headers of [
      type,
      { ...type, origin: "null" },
      { ...type, origin: "https://example.com" },
    ]) {
      expect((await put({ headers })).status).toBe(403);
    }
    const form = { "content-type": "text/plain", origin };
    expect((await put({ headers: form })).status).toBe(415);
    expect(memory.values.size).toBe(0);
  });

  it("allows ten deposits a minute from an address", async () => {
    const deposit = (i: number, address?: string) =>
      put({ body: { state: `${state}${i}`, iss, code }, address });
    for (let i = 0; i < 10; i++) expect((await deposit(i)).status).toBe(200);
    const refused = await deposit(10);
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await deposit(11, "192.0.2.2")).status).toBe(200);
    memory.clock.now += 60_000;
    expect((await deposit(12)).status).toBe(200);
  });

  it("allows forty reads a minute for an address and for a state", async () => {
    for (let i = 0; i < 40; i++) expect((await take()).status).toBe(200);
    expect((await take()).status).toBe(429);
    expect((await take({ address: "192.0.2.2" })).status).toBe(429);
    const other = { address: "192.0.2.2", body: { state: `${state}x` } };
    expect((await take(other)).status).toBe(200);
  });

  it("refuses deposits once 10,000 entries are live", async () => {
    const until = memory.clock.now / 1000 + 300;
    memory.sets.set(
      "croft:oauth:live",
      new Map(Array.from({ length: 10_000 }, (_, i) => [String(i), until])),
    );
    expect((await put()).status).toBe(429);
    memory.clock.now += 300_000;
    expect((await put()).status).toBe(200);
  });

  it("answers 503 without a store, or when it fails, and logs nothing", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map(
      (name) => vi.spyOn(console, name),
    );
    const broken = {
      hit: () => Promise.reject(new Error(code)),
    } as unknown as RelayStore;
    for (const store of [undefined, broken]) {
      for (const response of [await put({ store }), await take({ store })]) {
        expect(response.status).toBe(503);
        expect(await response.text()).not.toContain(code);
      }
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
