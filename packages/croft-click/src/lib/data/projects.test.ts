import { describe, expect, it } from "vitest";
import { projects } from "./projects";
import vercel from "../../../vercel.json";

describe("tools listed under croft.click", () => {
  const paths = projects
    .map((p) => new URL(p.url))
    .filter((url) => url.host === "croft.click" && url.pathname !== "/")
    .map((url) => url.pathname);

  it.each(paths)("routes %s to its app", (path) => {
    for (const source of [`${path}/`, `${path}/:path*`]) {
      const rewrite = vercel.rewrites.find((r) => r.source === source);
      expect(rewrite && new URL(rewrite.destination).pathname).toBe(source);
    }
    const redirect = vercel.redirects.find((r) => r.source === path);
    expect(redirect?.destination).toBe(`${path}/`);
  });
});
