/**
 * Compare an export with what an account already holds, the way Jasper's import
 * decides what to skip: by each record's `createdAt`. Public reads; no sign-in.
 */

import { listRecords } from '@ewanc26/bismuth/browser';
import type { ExportItem } from './preview';

export type Target = 'grain' | 'spark';

export interface AccountComparison {
	/** Already on the account, so an import would skip them. */
	present: number;
	absent: number;
	/** Stories and videos, which Grain does not take. */
	unsupported: number;
	/** No date in the export, so they cannot be matched. */
	undated: number;
}

async function times(
	pds: string,
	did: string,
	collection: string,
	signal?: AbortSignal
): Promise<Set<unknown>> {
	const records = await listRecords(pds, did, collection, signal);
	return new Set(records.map((record) => record.value.createdAt));
}

export async function compareWithAccount(
	items: ExportItem[],
	pds: string,
	did: string,
	target: Target,
	signal?: AbortSignal
): Promise<AccountComparison> {
	const posts = await times(
		pds,
		did,
		target === 'grain' ? 'social.grain.photo' : 'so.sprk.feed.post',
		signal
	);
	const stories =
		target === 'spark' ? await times(pds, did, 'so.sprk.story.post', signal) : new Set();
	const result = { present: 0, absent: 0, unsupported: 0, undated: 0 };
	for (const item of items) {
		if (target === 'grain' && (item.isStory || item.hasVideo)) result.unsupported++;
		else if (!item.createdAt) result.undated++;
		else if ((item.isStory ? stories : posts).has(item.createdAt)) result.present++;
		else result.absent++;
	}
	return result;
}
