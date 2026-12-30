import { defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'bismuth-web',
		compatibilityDate: '2026-12-30',
		compatibilityFlags: ['nodejs_compat']
	}
});
