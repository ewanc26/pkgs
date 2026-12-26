import { createHash, randomUUID } from "node:crypto";
import { readBody } from "./body";
import { parseDeposit, parseState, type Deposit } from "./deposit";
import { failure, limited, reply, unavailable } from "./respond";
import type { RelayStore } from "./store";

export const ENTRY_SECONDS = 300;
/** Outlasts the claim, so a live claim without an entry means it was read. */
const ENTRY_GRACE_SECONDS = 10;
export const DEPOSITS_PER_MINUTE = 10;
export const READS_PER_MINUTE = 40;
export const MAX_LIVE_ENTRIES = 10_000;
const ORIGIN = "https://croft.click";
const PREFIX = "croft:oauth:";

export interface RelayContext {
  request: Request;
  /** The caller's address. */
  address: string;
  store: RelayStore | undefined;
  /** Milliseconds since the epoch. */
  now?: number;
}

const digest = (value: string) =>
  createHash("sha384").update(value).digest("hex");

/** Seconds until the caller may try again, or 0 when this hit is within limits. */
async function overLimit(
  store: RelayStore,
  name: string,
  value: string,
  max: number,
  now: number,
) {
  const seconds = Math.floor(now / 1000);
  const window = Math.floor(seconds / 60);
  const count = await store.hit(
    `${PREFIX}rate:${name}:${digest(value)}:${window}`,
    60,
  );
  return count > max ? 60 - (seconds % 60) : 0;
}

/** `click.croft.oauth.putCallback`: the first deposit for a `state` wins. */
export async function putCallback({
  request,
  address,
  store,
  now = Date.now(),
}: RelayContext): Promise<Response> {
  const type = request.headers.get("content-type")?.split(";")[0];
  if (type?.trim().toLowerCase() !== "application/json") {
    return failure(415, "InvalidRequest", "Content-Type must be JSON");
  }
  if (request.headers.get("origin") !== ORIGIN) {
    return failure(403, "Forbidden", "Origin is not allowed");
  }
  if (!store) return unavailable();

  try {
    const wait = await overLimit(
      store,
      "put",
      address,
      DEPOSITS_PER_MINUTE,
      now,
    );
    if (wait) return limited(wait);

    const body = await readBody(request);
    const state = parseState(body?.state);
    const deposit = body && parseDeposit(body);
    if (!state || !deposit) {
      return failure(400, "InvalidRequest", "Invalid request body");
    }

    const id = digest(state);
    const seconds = Math.floor(now / 1000);
    const room = await store.reserve(
      `${PREFIX}live`,
      id,
      seconds,
      seconds + ENTRY_SECONDS,
      MAX_LIVE_ENTRIES,
    );
    if (!room) return limited(60);

    // The entry is written under its own name before the claim points at it,
    // so a reader never finds a claim whose entry is still on its way. The
    // claim outlives the read and stops the `state` being used again.
    const nonce = randomUUID();
    const entry = `${PREFIX}entry:${id}:${nonce}`;
    await store.putIfAbsent(
      entry,
      JSON.stringify(deposit),
      ENTRY_SECONDS + ENTRY_GRACE_SECONDS,
    );
    const first = await store.putIfAbsent(
      `${PREFIX}claim:${id}`,
      nonce,
      ENTRY_SECONDS,
    );
    if (!first) {
      // It would expire anyway, so a failure here must not hide the answer.
      await store.remove(entry).catch(() => {});
      return failure(
        400,
        "AlreadyDeposited",
        "A reply was already deposited for this state",
      );
    }
    return reply({});
  } catch {
    // Not logged: an error could describe the request.
    return unavailable();
  }
}

/** `click.croft.oauth.takeCallback`: hands the deposit over at most once. */
export async function takeCallback({
  request,
  address,
  store,
  now = Date.now(),
}: RelayContext): Promise<Response> {
  if (!store) return unavailable();

  try {
    const wait = await overLimit(
      store,
      "take-ip",
      address,
      READS_PER_MINUTE,
      now,
    );
    if (wait) return limited(wait);

    const state = parseState((await readBody(request))?.state);
    if (!state) return failure(400, "InvalidRequest", "Invalid request body");

    const stateWait = await overLimit(
      store,
      "take-state",
      state,
      READS_PER_MINUTE,
      now,
    );
    if (stateWait) return limited(stateWait);

    const id = digest(state);
    const nonce = await store.get(`${PREFIX}claim:${id}`);
    if (nonce === null) return reply({ status: "pending" });
    const entry = await store.take(`${PREFIX}entry:${id}:${nonce}`);
    if (entry === null) return reply({ status: "consumed" });
    return reply({ status: "complete", ...(JSON.parse(entry) as Deposit) });
  } catch {
    return unavailable();
  }
}
