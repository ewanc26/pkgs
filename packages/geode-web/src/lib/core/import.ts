/**
 * Import orchestration for the web app: plain TypeScript around
 * `@ewanc26/geode`, which does the reading, planning and writing.
 */

import type { Client } from '@atproto/lex';
import { com } from '@bsky/sdk/lexicons';
import {
	EmojiPublisher,
	readEmojiArchive,
	type AtprotoSession,
	type EmojiArchive,
	type ExistingState,
	type ImportPlan,
	type ImportResult
} from '@ewanc26/geode';
import type { QuotaWait } from '@ewanc26/landing-ui';

export interface RunCallbacks {
	onLog: (level: 'info' | 'warn' | 'error' | 'success', message: string) => void;
	onProgress: (done: number, total: number) => void;
	onWait: (wait: QuotaWait | null) => void;
	isCancelled: () => boolean;
	retryNow: () => boolean;
}

/** The OAuth session the browser client wraps. */
function sessionOf(client: Client): AtprotoSession {
	return client.agent as unknown as AtprotoSession;
}

export function readZip(file: File, prefix: string): Promise<EmojiArchive> {
	return readEmojiArchive(file, { prefix: prefix.trim() || undefined });
}

/** The emoji, packs and pack entries already in the account, to plan against. */
export function readExisting(client: Client): Promise<ExistingState> {
	return new EmojiPublisher({ session: sessionOf(client) }).readExisting();
}

export function didOf(client: Client): string {
	return sessionOf(client).did;
}

export async function runPlan(
	client: Client,
	plan: ImportPlan,
	dryRun: boolean,
	callbacks: RunCallbacks
): Promise<ImportResult> {
	const publisher = new EmojiPublisher({
		session: sessionOf(client),
		onLog: callbacks.onLog,
		isCancelled: callbacks.isCancelled,
		retryNow: callbacks.retryNow,
		onWait: (wait) => {
			callbacks.onWait(wait.remainingSeconds > 0 ? wait : null);
		}
	});
	const result = await publisher.run(plan, {
		dryRun,
		onProgress: ({ done, total }) => {
			callbacks.onWait(null);
			callbacks.onProgress(done, total);
		}
	});

	const written = result.created + result.replaced;
	if (!dryRun && written > 0) {
		try {
			await client.call(com.atproto.repo.createRecord, {
				repo: sessionOf(client).did,
				collection: 'click.croft.toolkit.use',
				record: {
					$type: 'click.croft.toolkit.use',
					tool: { $type: 'click.croft.tools.geode', recordsImported: written },
					createdAt: new Date().toISOString()
				}
			});
		} catch (err) {
			callbacks.onLog('warn', `Failed to log toolkit usage: ${(err as Error).message}`);
		}
	}
	return result;
}
