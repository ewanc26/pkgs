import type { RelayStore } from "./store";

type Command = (string | number)[];

/**
 * Upstash Redis over its REST API, configured by `UPSTASH_REDIS_REST_URL` and
 * `UPSTASH_REDIS_REST_TOKEN`, or the `KV_REST_API_*` pair the Vercel
 * integration sets. Returns undefined when neither pair is complete.
 *
 * Nothing is retried: a repeated `SET NX` or `GETDEL` whose first reply was
 * lost would report the wrong outcome. Errors carry no command or reply, since
 * those hold sign-in codes.
 */
export function upstashStore(
  env: Record<string, string | undefined>,
  fetcher: typeof fetch = fetch,
): RelayStore | undefined {
  const pair = [
    [env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN],
    [env.KV_REST_API_URL, env.KV_REST_API_TOKEN],
  ].find(([url, token]) => url && token);
  if (!pair) return undefined;
  const [url, token] = pair as [string, string];
  const base = url.replace(/\/+$/, "");

  async function send(path: string, body: unknown): Promise<unknown> {
    try {
      const response = await fetcher(`${base}${path}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) return await response.json();
    } catch {
      // Replaced below, so that nothing from the request escapes.
    }
    throw new Error("relay store unavailable");
  }

  function result(reply: unknown): unknown {
    if (!reply || typeof reply !== "object" || !("result" in reply)) {
      throw new Error("relay store unavailable");
    }
    return reply.result;
  }

  const run = async (command: Command) => result(await send("", command));

  async function transaction(commands: Command[]): Promise<unknown[]> {
    const replies = await send("/multi-exec", commands);
    if (!Array.isArray(replies)) throw new Error("relay store unavailable");
    return replies.map(result);
  }

  const text = (value: unknown) => (typeof value === "string" ? value : null);

  return {
    async putIfAbsent(key, value, seconds) {
      return (await run(["SET", key, value, "NX", "EX", seconds])) === "OK";
    },
    async get(key) {
      return text(await run(["GET", key]));
    },
    async take(key) {
      return text(await run(["GETDEL", key]));
    },
    async remove(key) {
      await run(["DEL", key]);
    },
    async hit(key, seconds) {
      const [, count] = await transaction([
        ["SET", key, 0, "NX", "EX", seconds],
        ["INCR", key],
      ]);
      return Number(count);
    },
    async reserve(key, member, now, expires, limit) {
      const [, added, size] = await transaction([
        ["ZREMRANGEBYSCORE", key, "-inf", now],
        ["ZADD", key, "NX", expires, member],
        ["ZCARD", key],
        ["EXPIRE", key, expires - now],
      ]);
      if (Number(added) === 1 && Number(size) > limit) {
        await run(["ZREM", key, member]);
        return false;
      }
      return true;
    },
  };
}
