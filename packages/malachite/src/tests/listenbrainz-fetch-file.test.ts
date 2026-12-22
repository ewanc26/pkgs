/**
 * Tests for the ListenBrainz fetch as the CLI uses it: the listens are written
 * to a .jsonl file that the --input path reads, and an abort stops the fetch.
 *
 * Mocks globalThis.fetch. No test touches the network or uses a real token.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fetchListenBrainzToFile } from "../lib/listenbrainz.js";
import { parseListenBrainzJson } from "../lib/listenbrainz.js";
import { getMalachiteStateDir } from "../utils/platform.js";
import {
  FIXTURE_TOKEN,
  FIXTURE_USER,
  VALID_TOKEN_RESPONSE,
  fixtureListen,
  listensResponse,
} from "./fixtures/listenbrainz-api.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Replaces fetch for `run`. Like the real fetch, it rejects once the request's signal has aborted. */
async function withMockFetch<T>(
  handler: (url: URL) => Response,
  run: (requested: URL[]) => Promise<T>,
): Promise<T> {
  const realFetch = globalThis.fetch;
  const requested: URL[] = [];
  globalThis.fetch = (async (
    input: Parameters<typeof fetch>[0],
    init?: RequestInit,
  ) => {
    if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const url = new URL(String(input));
    requested.push(url);
    return handler(url);
  }) as typeof fetch;
  try {
    return await run(requested);
  } finally {
    globalThis.fetch = realFetch;
  }
}

describe("fetchListenBrainzToFile", () => {
  it("writes the listens as a .jsonl file the --input path reads, without the token", async () => {
    const listens = [fixtureListen(1700000300), fixtureListen(1700000200)];
    await withMockFetch(
      (url) =>
        url.pathname === "/1/validate-token"
          ? json(VALID_TOKEN_RESPONSE)
          : json(listensResponse(listens)),
      async () => {
        const filePath = await fetchListenBrainzToFile(FIXTURE_TOKEN, {
          minIntervalMs: 0,
        });
        try {
          assert.ok(
            filePath.startsWith(
              path.join(getMalachiteStateDir(), "listenbrainz"),
            ),
          );
          assert.ok(path.basename(filePath).startsWith(FIXTURE_USER));
          const content = fs.readFileSync(filePath, "utf-8");
          assert.ok(
            !content.includes(FIXTURE_TOKEN),
            "the token must not be written to the file",
          );
          const parsed = parseListenBrainzJson(filePath);
          assert.strictEqual(parsed.length, listens.length);
        } finally {
          fs.rmSync(filePath, { force: true });
        }
      },
    );
  });

  it("stops making requests when the signal aborts, and rejects with AbortError", async () => {
    const controller = new AbortController();
    await withMockFetch(
      (url) => {
        if (url.pathname === "/1/validate-token")
          return json(VALID_TOKEN_RESPONSE);
        // The real fetch rejects when its signal aborts while the request is in flight.
        controller.abort();
        throw new DOMException("Aborted", "AbortError");
      },
      async (requested) => {
        await assert.rejects(
          () =>
            fetchListenBrainzToFile(FIXTURE_TOKEN, {
              minIntervalMs: 0,
              signal: controller.signal,
            }),
          (err: Error) => err.name === "AbortError",
        );
        const listenRequests = requested.filter((u) =>
          u.pathname.endsWith("/listens"),
        );
        assert.strictEqual(
          listenRequests.length,
          1,
          "no listens request starts after the abort",
        );
      },
    );
  });
});
