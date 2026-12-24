import { describe, expect, it } from "vitest";
import { projects } from "./projects";
import vercel from "../../../vercel.json";

describe("tools listed under croft.click", () => {
  const paths = projects.map((p) => new URL(p.url))
    .filter((url) => url.host === "croft.click" && url.pathname !== "/")
    .map((url) => url.pathname);

  it.each(paths)("routes %s to its app", (path) => {
    const sources = vercel.rewrites.map((rewrite) => rewrite.source);
    expect(sources).toContain(`${path}/`);
    expect(sources).toContain(`${path}/:path*`);
    expect(vercel.redirects.map((redirect) => redirect.source)).toContain(path);
  });
});
