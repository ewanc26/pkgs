import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const bytes = readFileSync(
  new URL("../../../static/oauth/cobalt/client-metadata.json", import.meta.url),
);

describe("Cobalt's client metadata", () => {
  it("is byte for byte the document Cobalt publishes", () => {
    // `git hash-object` of docs/oauth-client-metadata.json in ewanc26/cobalt.
    const blob = createHash("sha1")
      .update(`blob ${bytes.length}\0`)
      .update(bytes)
      .digest("hex");
    expect(blob).toBe("6a79d358fb1ba8c73f5184bf6d67ff190e4f58a3");
  });

  it("names the hosted callback", () => {
    expect(JSON.parse(bytes.toString()).redirect_uris).toEqual([
      "https://croft.click/oauth/cobalt/callback",
    ]);
  });
});
