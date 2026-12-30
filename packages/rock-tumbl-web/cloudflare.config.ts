import { defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'rock-tumbl-web',
		compatibilityDate: '2026-12-30',
		compatibilityFlags: ['nodejs_compat']
	}
});
