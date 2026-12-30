import { defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'geode-web',
		compatibilityDate: '2026-12-30',
		compatibilityFlags: ['nodejs_compat']
	}
});
