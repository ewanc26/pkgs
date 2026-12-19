import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as {
	version: string;
};
const malachitePkg = JSON.parse(
	readFileSync(new URL('../malachite/package.json', import.meta.url), 'utf-8')
) as { version: string };

export default defineConfig({
	plugins: [tailwindcss(), svelte()],
	clearScreen: false,
	server: {
		host: '127.0.0.1',
		port: 1420,
		strictPort: true,
		watch: { ignored: ['**/src-tauri/**'] }
	},
	define: {
		__APP_VERSION__: JSON.stringify(pkg.version),
		__MALACHITE_VERSION__: JSON.stringify(malachitePkg.version)
	},
	build: {
		target: 'es2022',
		chunkSizeWarningLimit: 2000
	},
	test: {
		environment: 'node',
		include: ['src/**/*.test.ts']
	}
});
