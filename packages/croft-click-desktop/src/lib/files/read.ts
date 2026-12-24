import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';

export type MalachiteSource = 'lastfm' | 'spotify';

interface ExportFileEntry {
	path: string;
	name: string;
	text: string;
	size: number;
	lastModified: number;
}

/** Read export files (or a folder of them) through the Rust side. */
export async function readExportFiles(paths: string[], source: MalachiteSource): Promise<File[]> {
	const extensions = source === 'lastfm' ? ['csv'] : ['json'];
	const entries = await invoke<ExportFileEntry[]>('read_export_files', { paths, extensions });
	return entries.map(
		(entry) =>
			new File([entry.text], entry.name, {
				type: source === 'lastfm' ? 'text/csv' : 'application/json',
				lastModified: entry.lastModified
			})
	);
}

/** A folder of Spotify exports often includes other JSON files; prefer StreamingHistory files. */
export function preferSpotifyHistoryFiles(files: File[]): File[] {
	const history = files.filter((file) => /streaming[_\s-]?history/i.test(file.name));
	return history.length > 0 ? history : files;
}

export async function pickLastFmFile(): Promise<File[]> {
	const picked = await open({
		title: 'Choose a Last.fm CSV export',
		multiple: false,
		directory: false,
		filters: [{ name: 'Last.fm CSV export', extensions: ['csv'] }]
	});
	if (!picked || Array.isArray(picked)) return [];
	return readExportFiles([picked], 'lastfm');
}

export async function pickSpotifyFiles(mode: 'files' | 'folder'): Promise<File[]> {
	if (mode === 'folder') {
		const picked = await open({
			title: 'Choose a folder with Spotify JSON exports',
			multiple: false,
			directory: true
		});
		if (!picked || Array.isArray(picked)) return [];
		return preferSpotifyHistoryFiles(await readExportFiles([picked], 'spotify'));
	}
	const picked = await open({
		title: 'Choose Spotify JSON exports',
		multiple: true,
		directory: false,
		filters: [{ name: 'Spotify JSON export', extensions: ['json'] }]
	});
	if (!picked) return [];
	return readExportFiles(Array.isArray(picked) ? picked : [picked], 'spotify');
}

/**
 * Read files dropped onto the window. Tauri intercepts native drag and drop,
 * so the paths arrive from the Rust side rather than through HTML File objects.
 */
export async function readDroppedExportFiles(
	paths: string[],
	source: MalachiteSource
): Promise<File[]> {
	const files = await readExportFiles(paths, source);
	return source === 'spotify' ? preferSpotifyHistoryFiles(files) : files;
}

export async function openExternalUrl(url: string): Promise<void> {
	const parsed = new URL(url);
	if (
		parsed.protocol !== 'https:' &&
		!(parsed.protocol === 'http:' && parsed.hostname === '127.0.0.1')
	) {
		throw new Error('Refusing to open a link that is not HTTPS.');
	}
	await openUrl(parsed.toString());
}

export async function saveLogFile(contents: string, defaultName: string): Promise<string | null> {
	const path = await save({
		title: 'Save log',
		defaultPath: defaultName,
		filters: [{ name: 'Text log', extensions: ['txt', 'log'] }]
	});
	if (!path) return null;
	await invoke<void>('write_text_file', { path, contents });
	return path;
}

export interface MarkdownWrite {
	written: string[];
	skipped: string[];
}

/** Read one JSON record the user picks. Returns null if they cancel. */
export async function pickJsonRecord(): Promise<{ name: string; text: string } | null> {
	const picked = await open({
		title: 'Choose a JSON record',
		multiple: false,
		directory: false,
		filters: [{ name: 'JSON record', extensions: ['json'] }]
	});
	if (!picked || Array.isArray(picked)) return null;
	const [entry] = await invoke<ExportFileEntry[]>('read_export_files', {
		paths: [picked],
		extensions: ['json']
	});
	return entry ? { name: entry.name, text: entry.text } : null;
}

export async function saveMarkdownFile(
	contents: string,
	defaultName: string
): Promise<string | null> {
	const path = await save({
		title: 'Save Markdown',
		defaultPath: defaultName,
		filters: [{ name: 'Markdown', extensions: ['md'] }]
	});
	if (!path) return null;
	await invoke<void>('write_text_file', { path, contents });
	return path;
}

/** Ask for a folder, then write the files into it without replacing any. */
export async function saveMarkdownFolder(
	files: { name: string; contents: string }[]
): Promise<MarkdownWrite | null> {
	const dir = await open({
		title: 'Choose a folder for the Markdown files',
		multiple: false,
		directory: true
	});
	if (!dir || Array.isArray(dir)) return null;
	return invoke<MarkdownWrite>('write_markdown_files', { dir, files });
}

/** Pick a ZIP of images, or one image, and read its bytes. Returns null if cancelled. */
export async function pickEmojiArchive(): Promise<File | null> {
	const picked = await open({
		title: 'Choose a ZIP of images, or one image',
		multiple: false,
		directory: false,
		filters: [{ name: 'ZIP or image', extensions: ['zip', 'png', 'apng', 'gif', 'webp'] }]
	});
	if (!picked || Array.isArray(picked)) return null;
	const bytes = await invoke<ArrayBuffer>('read_archive_file', { path: picked });
	return new File([bytes], picked.split(/[\\/]/).pop() || 'emoji.zip');
}

export async function copyToClipboard(text: string): Promise<boolean> {
	try {
		if (navigator.clipboard?.writeText) {
			await navigator.clipboard.writeText(text);
			return true;
		}
	} catch {
		// fall back below
	}
	try {
		const area = document.createElement('textarea');
		area.value = text;
		area.setAttribute('readonly', '');
		area.style.position = 'fixed';
		area.style.opacity = '0';
		document.body.appendChild(area);
		area.select();
		const ok = document.execCommand('copy');
		area.remove();
		return ok;
	} catch {
		return false;
	}
}
