/** Geode in the desktop app: `@ewanc26/geode` reads, plans and writes; this adds sign-in loss. */

import {
	EmojiPublisher,
	checkPackName,
	isImagePath,
	planImport,
	readEmojiArchive,
	readEmojiImage,
	type AtprotoSession,
	type EmojiArchive,
	type ImportPlan,
	type ImportResult
} from '@ewanc26/geode';
import { configure } from '@zip.js/zip.js';
import { isSessionError, type PermitWaitInfo } from '@ewanc26/croft-click-core';

// zip.js unpacks in a `blob:` worker by default, which the app's CSP refuses.
configure({ useWebWorkers: false });

export interface GeodeOptions {
	packName: string;
	description: string;
	overwrite: boolean;
}

export interface GeodeCallbacks {
	onLog: (level: 'info' | 'warn' | 'error', message: string) => void;
	onProgress: (done: number, total: number) => void;
	onWait: (wait: PermitWaitInfo | null) => void;
	isCancelled: () => boolean;
	retryNow: () => boolean;
}

export interface GeodeOutcome extends ImportResult {
	/** The server stopped accepting the sign-in, so the run ended early. */
	signInLost: boolean;
}

export function readArchive(file: File, prefix: string): Promise<EmojiArchive> {
	const options = { prefix: prefix.trim() || undefined };
	return isImagePath(file.name)
		? readEmojiImage(file, file.name, options)
		: readEmojiArchive(file, options);
}

function nothingWritten(plan: ImportPlan | null): ImportResult {
	return {
		packUri: plan?.pack.existingUri ?? '',
		created: 0,
		replaced: 0,
		kept: 0,
		conflicts: 0,
		added: 0,
		failed: [],
		cancelled: false
	};
}

/** Read what the account has now and decide what an import would write. */
export async function planEmoji(
	session: AtprotoSession,
	archive: EmojiArchive,
	options: GeodeOptions,
	callbacks?: Pick<GeodeCallbacks, 'onWait' | 'isCancelled' | 'retryNow'>
): Promise<ImportPlan> {
	const existing = await new EmojiPublisher({
		session,
		isCancelled: callbacks?.isCancelled,
		retryNow: callbacks?.retryNow,
		onWait: (wait) => callbacks?.onWait(wait.remainingSeconds > 0 ? wait : null)
	}).readExisting();
	return planImport(archive.emojis, existing, session.did, {
		packName: checkPackName(options.packName),
		description: options.description.trim() || undefined,
		overwrite: options.overwrite
	});
}

/**
 * Carry out an import. The plan is made again from the account as it is now, so
 * running it again after a stop or a failure picks up without duplicating.
 */
export async function importEmoji(
	session: AtprotoSession,
	archive: EmojiArchive,
	options: GeodeOptions,
	callbacks: GeodeCallbacks
): Promise<GeodeOutcome> {
	let signInLost = false;
	// The publisher carries on past a failed emoji, so watch for a dead sign-in here.
	const watched: AtprotoSession = {
		did: session.did,
		fetchHandler: async (path, init) => {
			try {
				const response = await session.fetchHandler(path, init);
				if (response.status === 401) signInLost = true;
				return response;
			} catch (error) {
				if (isSessionError(error)) signInLost = true;
				throw error;
			}
		}
	};

	// A stop during a rate-limit wait makes the read throw.
	const plan = await planEmoji(watched, archive, options, callbacks).catch((error: unknown) => {
		if (callbacks.isCancelled()) return null;
		throw error;
	});
	// `run` writes the pack before it first looks for a stop.
	if (!plan || callbacks.isCancelled()) {
		return { ...nothingWritten(plan), cancelled: true, signInLost };
	}
	const publisher = new EmojiPublisher({
		session: watched,
		onLog: callbacks.onLog,
		isCancelled: () => signInLost || callbacks.isCancelled(),
		retryNow: callbacks.retryNow,
		onWait: (wait) => callbacks.onWait(wait.remainingSeconds > 0 ? wait : null)
	});
	// The pack is written outside the publisher's per-emoji error handling.
	const result = await publisher
		.run(plan, {
			onProgress: ({ done, total }) => {
				callbacks.onWait(null);
				callbacks.onProgress(done, total);
			}
		})
		.catch((error: unknown): ImportResult => {
			if (!signInLost && !callbacks.isCancelled()) throw error;
			return { ...nothingWritten(plan), cancelled: true };
		});

	const written = result.created + result.replaced;
	if (written > 0 && !signInLost) {
		await publisher.logToolkitUse(written).catch((error: unknown) => {
			const reason = error instanceof Error ? error.message : String(error);
			callbacks.onLog('warn', `Could not record toolkit usage: ${reason}`);
		});
	}
	return { ...result, signInLost };
}
