import { describe, expect, it, vi } from "vitest";
import { upstashStore } from "./upstash";

const env = {
  UPSTASH_REDIS_REST_URL: "https://redis.example/",
  UPSTASH_REDIS_REST_TOKEN: "token",
};

/** A store whose Upstash replies are the given bodies, in turn. */
function mocked(...replies: unknown[]) {
  const fetcher = vi.fn<typeof fetch>();
  for (const body of replies) {
    fetcher.mockResolvedValueOnce(Response.json(body));
  }
  const sent = () =>
    fetcher.mock.calls.map(([url, init]) => [
      url,
      JSON.parse(String(init?.body)),
    ]);
  return { store: upstashStore(env, fetcher)!, fetcher, sent };
}

describe("upstashStore", () => {
  it("needs a complete pair of variables", () => {
    expect(upstashStore({})).toBeUndefined();
    expect(
      upstashStore({ UPSTASH_REDIS_REST_URL: "https://redis.example" }),
    ).toBeUndefined();
    expect(
      upstashStore({
        KV_REST_API_URL: "https://redis.example",
        KV_REST_API_TOKEN: "token",
      }),
    ).toBeDefined();
  });

  it("puts with SET NX EX and takes with GETDEL", async () => {
    const { store, fetcher, sent } = mocked(
      { result: "OK" },
      { result: null },
      { result: "value" },
    );
    expect(await store.putIfAbsent("k", "v", 300)).toBe(true);
    expect(await store.putIfAbsent("k", "v", 300)).toBe(false);
    expect(await store.take("k")).toBe("value");
    expect(sent()).toEqual([
      ["https://redis.example", ["SET", "k", "v", "NX", "EX", 300]],
      ["https://redis.example", ["SET", "k", "v", "NX", "EX", 300]],
      ["https://redis.example", ["GETDEL", "k"]],
    ]);
    expect(fetcher.mock.calls[0]![1]?.headers).toMatchObject({
      authorization: "Bearer token",
    });
  });

  it("counts inside a transaction that sets the expiry first", async () => {
    const { store, sent } = mocked([{ result: "OK" }, { result: 1 }]);
    expect(await store.hit("c", 60)).toBe(1);
    expect(sent()).toEqual([
      [
        "https://redis.example/multi-exec",
        [
          ["SET", "c", 0, "NX", "EX", 60],
          ["INCR", "c"],
        ],
      ],
    ]);
  });

  it("withdraws a reservation past the limit", async () => {
    const replies = [
      { result: 0 },
      { result: 1 },
      { result: 3 },
      { result: 1 },
    ];
    const { store, sent } = mocked(replies, { result: 1 });
    expect(await store.reserve("z", "m", 10, 310, 2)).toBe(false);
    expect(sent()[1]).toEqual(["https://redis.example", ["ZREM", "z", "m"]]);
  });

  it("never repeats a request, and keeps it out of errors", async () => {
    for (const reply of [
      Response.json({ error: "ERR secret" }, { status: 400 }),
      Response.json({ error: "ERR secret" }),
      new Response("secret"),
    ]) {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(reply);
      const attempt = upstashStore(env, fetcher)!.take("secret");
      await expect(attempt).rejects.toThrow(/^relay store unavailable$/);
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
  });
});
