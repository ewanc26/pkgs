/** Jasper importing in the desktop app: `@ewanc26/jasper` publishes; this adds resume and sign-in loss. */

import type { Client } from '@atproto/lex';
import {
	clearBrowserImportState,
	fileMatchesState,
	getBrowserRemainingPosts,
	loadBrowserImportState,
	runImport,
	stateBelongsTo,
	type BrowserImportState
} from '@ewanc26/jasper/browser';
import { isSessionError, type PermitWaitInfo } from '@ewanc26/croft-click-core';
import { configure } from '@zip.js/zip.js';
import type { Target } from './account';

// zip.js unpacks in a `blob:` worker by default, which the app's CSP refuses.
configure({ useWebWorkers: false });

export interface ImportCallbacks {
	onLog: (level: string, message: string) => void;
	onProgress: (current: number, total: number) => void;
	onWait: (wait: PermitWaitInfo | null) => void;
	isCancelled: () => boolean;
	retryNow: () => boolean;
}

export interface ImportOutcome {
	/** Photos on Grain; posts and stories on Spark. */
	imported: number;
	failed: number;
	dailyLimitReached: boolean;
	/** The server stopped accepting the sign-in, so the run was ended. */
	sessionError: unknown;
}

/** Progress this file, account and target can carry on from, if there is any. */
export function savedProgress(file: File, did: string, target: Target): BrowserImportState | null {
	const saved = loadBrowserImportState();
	return saved &&
		saved.target === target &&
		fileMatchesState(file, saved) &&
		stateBelongsTo(saved, did)
		? saved
		: null;
}

/** How many posts a saved run got through, and how many it still has to do. */
export function countProgress(saved: BrowserImportState): { done: number; left: number } {
	return { done: new Set(saved.importedTimestamps).size, left: getBrowserRemainingPosts(saved) };
}

export function forgetProgress(): void {
	clearBrowserImportState();
}

export async function importExport(
	client: Client,
	file: File,
	target: Target,
	callbacks: ImportCallbacks
): Promise<ImportOutcome> {
	let sessionError: unknown = null;
	// Without this, a lost sign-in would fail every remaining post one by one.
	const watched = new Proxy(client, {
		get(object, property, receiver) {
			if (property !== 'xrpc') return Reflect.get(object, property, receiver);
			return async (...args: unknown[]) => {
				try {
					return await (object as unknown as { xrpc(...a: unknown[]): Promise<unknown> }).xrpc(
						...args
					);
				} catch (cause) {
					if (isSessionError(cause)) sessionError = cause;
					throw cause;
				}
			};
		}
	});

	const result = await runImport(
		watched,
		file,
		false,
		null,
		undefined,
		undefined,
		callbacks.onProgress,
		callbacks.onLog,
		savedProgress(file, client.assertDid, target) ?? undefined,
		undefined,
		target,
		false,
		undefined,
		{
			isCancelled: () => sessionError !== null || callbacks.isCancelled(),
			onWait: callbacks.onWait,
			onResume: () => callbacks.onWait(null),
			retryNow: callbacks.retryNow
		}
	).catch((cause: unknown) => {
		if (sessionError !== null) return null;
		throw cause;
	});

	return {
		imported: result?.photosImported ?? 0,
		failed: result?.errors ?? 0,
		dailyLimitReached: result?.dailyLimitReached === true,
		sessionError
	};
}
