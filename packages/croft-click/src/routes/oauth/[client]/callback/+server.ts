import { error } from "@sveltejs/kit";
import { callbackPage } from "../../../../lib/oauth/callback/page";
import type { EntryGenerator, RequestHandler } from "./$types";

/** Consoles with published client metadata under `static/oauth/`. */
const clients: Record<string, string> = { cobalt: "Cobalt for Wii U" };

export const prerender = true;
export const entries: EntryGenerator = () =>
  Object.keys(clients).map((client) => ({ client }));

// Prerendered, so the headers that protect the live page are in vercel.json.
// The content type has no parameters: that is how Kit knows to write HTML.
export const GET: RequestHandler = ({ params }) => {
  if (!Object.hasOwn(clients, params.client)) error(404, "Unknown client");
  return new Response(callbackPage(clients[params.client]!), {
    headers: { "content-type": "text/html" },
  });
};
