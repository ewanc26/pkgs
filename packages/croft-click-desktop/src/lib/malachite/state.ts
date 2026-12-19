import type { MalachiteSource } from '../files/read';

const STORAGE_KEY = 'croft-click:malachite:last-import';

export interface SavedImportState {
	source: MalachiteSource;
	recordsProcessed: number;
	totalRecords: number;
	successCount: number;
	errorCount: number;
	fingerprint: string;
	updatedAt: number;
	completed: boolean;
}

export interface ImportFingerprintOptions {
	reverseOrder: boolean;
	fresh: boolean;
	dryRun: boolean;
	rocksky: boolean;
}

function storage(): Storage | null {
	try {
		if (typeof localStorage === 'undefined') return null;
		return localStorage;
	} catch {
		return null;
	}
}

/** FNV-1a hash, used only to tell exports apart for resume hints. */
function hash(input: string): string {
	let value = 0x811c9dc5;
	for (let i = 0; i < input.length; i += 1) {
		value ^= input.charCodeAt(i);
		value = Math.imul(value, 0x01000193);
	}
	return (value >>> 0).toString(16).padStart(8, '0');
}

/**
 * Identify an import by its source, options and file metadata (name, size,
 * last-modified time). File contents stay out of this fingerprint.
 */
export function importFingerprint(
	source: MalachiteSource,
	options: ImportFingerprintOptions,
	files: Array<{ name: string; size: number; lastModified: number }>
): string {
	const filePart = files
		.map((file) => `${file.name}:${file.size}:${file.lastModified}`)
		.sort()
		.join(',');
	const optionPart = [
		source,
		options.reverseOrder ? 'reverse' : 'forward',
		options.fresh ? 'fresh' : 'cached',
		options.dryRun ? 'dry' : 'write',
		options.rocksky ? 'rocksky' : 'teal'
	].join('|');
	return `${files.length}-${hash(`${optionPart}|${filePart}`)}`;
}

export function loadSavedImportState(): SavedImportState | null {
	const store = storage();
	if (!store) return null;
	try {
		const raw = store.getItem(STORAGE_KEY);
		if (!raw) return null;
		const value = JSON.parse(raw) as Partial<SavedImportState>;
		if (
			(value.source === 'lastfm' || value.source === 'spotify') &&
			typeof value.recordsProcessed === 'number' &&
			typeof value.totalRecords === 'number' &&
			typeof value.fingerprint === 'string' &&
			typeof value.updatedAt === 'number'
		) {
			return {
				source: value.source,
				recordsProcessed: value.recordsProcessed,
				totalRecords: value.totalRecords,
				successCount: typeof value.successCount === 'number' ? value.successCount : 0,
				errorCount: typeof value.errorCount === 'number' ? value.errorCount : 0,
				fingerprint: value.fingerprint,
				updatedAt: value.updatedAt,
				completed: value.completed === true
			};
		}
	} catch {
		// ignore corrupt state
	}
	return null;
}

export function saveImportState(state: SavedImportState): void {
	const store = storage();
	if (!store) return;
	try {
		store.setItem(STORAGE_KEY, JSON.stringify(state));
	} catch {
		// localStorage may be full or disabled; progress is still visible in the window
	}
}

export function clearImportState(): void {
	const store = storage();
	if (!store) return;
	try {
		store.removeItem(STORAGE_KEY);
	} catch {
		// ignore
	}
}
