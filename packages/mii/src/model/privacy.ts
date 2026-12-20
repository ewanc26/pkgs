import type { Mii } from './types.js';

/** A copy without the Mii ID, system ID and creator MAC (and without uninterpreted bits). */
export function stripIdentity(mii: Mii): Mii {
	const out = structuredClone(mii);
	delete out.identity;
	return out;
}
