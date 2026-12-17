import { rolesAfterGrant } from './roles.js';

/** The part of a space member this package uses. */
export interface MemberLike {
	readonly did: string;
	readonly roles: readonly string[];
	setRoles(roles: string[]): Promise<void>;
}

/** The part of a space this package uses: a paged member list. */
export interface SpaceLike {
	members(paging?: { cursor?: string; limit?: number }): Promise<{ members: MemberLike[]; cursor: string | undefined }>;
}

export interface GrantContext {
	supporters: ReadonlySet<string>;
	roleKey: string;
	log: (message: string) => void;
}

/** Adds the role to one member if they are a supporter and do not have it yet. */
export async function grantIfSupporter(member: MemberLike, ctx: GrantContext): Promise<'granted' | 'skipped'> {
	if (!ctx.supporters.has(member.did)) return 'skipped';
	const next = rolesAfterGrant(member.roles, ctx.roleKey);
	if (!next) return 'skipped';
	await member.setRoles(next);
	ctx.log(`granted role to ${member.did}`);
	return 'granted';
}

export interface ReconcileResult {
	checked: number;
	granted: number;
	failed: number;
}

/**
 * Walks every member of the space and grants the role to supporters who lack
 * it. A failure on one member is logged and counted, and the walk continues.
 */
export async function reconcileSpace(space: SpaceLike, ctx: GrantContext): Promise<ReconcileResult> {
	const result: ReconcileResult = { checked: 0, granted: 0, failed: 0 };
	let cursor: string | undefined;
	do {
		const page = await space.members({ cursor, limit: 100 });
		for (const member of page.members) {
			result.checked += 1;
			try {
				if ((await grantIfSupporter(member, ctx)) === 'granted') result.granted += 1;
			} catch (error) {
				result.failed += 1;
				ctx.log(`could not grant role to ${member.did}: ${errorMessage(error)}`);
			}
		}
		cursor = page.cursor;
	} while (cursor);
	return result;
}

export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
