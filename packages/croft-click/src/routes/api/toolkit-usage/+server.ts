import { loadGlobalToolkitUsage } from "../../../lib/server/toolkit-usage";

// Cached, aggregate-only usage summary. Shared-cache headers keep page traffic
// from turning into unbounded relay/PDS traffic (see AGENTS.md).
export async function GET() {
  try {
    const summary = await loadGlobalToolkitUsage();
    return Response.json(summary, {
      headers: {
        "cache-control": "public, s-maxage=300, stale-while-revalidate=3600",
      },
    });
  } catch {
    return Response.json(
      { error: "Toolkit usage is temporarily unavailable" },
      { status: 502 },
    );
  }
}
