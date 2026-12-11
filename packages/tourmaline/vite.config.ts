import adapter from "@sveltejs/adapter-vercel";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      // Served at croft.click/tourmaline: croft.click proxies this path here.
      paths: { base: "/tourmaline" },
      preprocess: vitePreprocess(),
      compilerOptions: {
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes("node_modules") ? undefined : true,
      },
      // Same maxDuration as src/routes/api/scrobbles: one shared config for every route,
      // so adapter-vercel builds a single function that can match the /tourmaline base path.
      adapter: adapter({ runtime: "nodejs22.x", maxDuration: 300 }),
    }),
  ],
});
