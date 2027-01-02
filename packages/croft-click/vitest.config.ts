import { defineConfig } from "vitest/config";

// Separate from vite.config.ts: the Cloudflare adapter plugin there is
// incompatible with vitest's ssr environment. The tests only import
// relative modules, so they need no SvelteKit plugin.
export default defineConfig({
  test: { include: ["src/**/*.test.ts"] },
});
