import { defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'jasper-web',
		compatibilityDate: '2026-12-30',
		compatibilityFlags: ['nodejs_compat']
	}
});
