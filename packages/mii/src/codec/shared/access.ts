import type { Mii } from '../../model/types.js';

const BOOLEAN_PATHS = new Set(['favourite', 'hair.flip', 'mole.enabled']);

/** Read a numeric model value by dotted path; undefined when the format lacks it. */
export function getValue(mii: Mii, path: string): number | undefined {
	let cur: unknown = mii;
	for (const part of path.split('.')) {
		if (cur === null || typeof cur !== 'object') return undefined;
		cur = (cur as Record<string, unknown>)[part];
	}
	if (path === 'sex') return cur === 'female' ? 1 : cur === 'male' ? 0 : undefined;
	if (BOOLEAN_PATHS.has(path)) return typeof cur === 'boolean' ? (cur ? 1 : 0) : undefined;
	return typeof cur === 'number' ? cur : undefined;
}

export function setValue(target: Record<string, unknown>, path: string, value: number): void {
	const parts = path.split('.');
	let cur = target;
	for (const part of parts.slice(0, -1)) {
		const next = cur[part];
		if (next === undefined) cur[part] = {};
		cur = cur[part] as Record<string, unknown>;
	}
	const last = parts[parts.length - 1];
	if (path === 'sex') cur[last] = value ? 'female' : 'male';
	else if (BOOLEAN_PATHS.has(path)) cur[last] = value !== 0;
	else cur[last] = value;
}
