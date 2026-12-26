import { takeCallback } from "../../../lib/server/oauth/relay";
import { upstashStore } from "../../../lib/server/oauth/upstash";
import type { RequestHandler } from "./$types";

export const prerender = false;

export const POST: RequestHandler = ({ request, getClientAddress }) =>
  takeCallback({
    request,
    address: getClientAddress(),
    store: upstashStore(process.env),
  });
