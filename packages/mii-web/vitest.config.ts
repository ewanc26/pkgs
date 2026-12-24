import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

// Component tests mount the editor's building blocks in jsdom. Its logic
// lives in src/lib/editor and is tested there under node. The editor page is mounted
// with a stub for SvelteKit's $app/paths and an in-memory account.
export default defineConfig({
	plugins: [svelte()],
	resolve: {
		conditions: ['browser'],
		alias: { '$app/paths': fileURLToPath(new URL('./src/lib/testing/app-paths.ts', import.meta.url)) }
	},
	test: { environment: 'jsdom', include: ['src/lib/components/*.test.ts', 'src/lib/library/*.test.ts', 'src/routes/**/*.test.ts'] }
});
