import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

// Component tests mount the editor's building blocks in jsdom. The editor route
// itself needs SvelteKit's runtime ($app/*), so its logic lives in src/lib/editor
// and is tested there under node.
export default defineConfig({
	plugins: [svelte()],
	resolve: { conditions: ['browser'] },
	test: { environment: 'jsdom', include: ['src/lib/components/*.test.ts', 'src/lib/library/*.test.ts'] }
});
