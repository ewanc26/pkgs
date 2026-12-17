/**
 * Role lookup and the grant decision. Kept free of SDK calls so it can be
 * tested directly.
 */

export interface RoleLike {
	name: string;
	rkey: string;
}

/** Finds the record key of the role with this exact name. */
export function findRoleKey(roles: readonly RoleLike[], name: string): string {
	const matches = roles.filter((role) => role.name === name);
	if (matches.length === 0) {
		throw new Error(`No role named "${name}" in this space`);
	}
	if (matches.length > 1) {
		throw new Error(`More than one role named "${name}" in this space; rename one of them`);
	}
	return matches[0].rkey;
}

/**
 * The complete role set a member should have after the grant, or `undefined`
 * when they already hold the role. `setRoles` replaces the whole set, so the
 * current roles must be kept.
 */
export function rolesAfterGrant(currentRoles: readonly string[], roleKey: string): string[] | undefined {
	if (currentRoles.includes(roleKey)) return undefined;
	return [...currentRoles, roleKey];
}
