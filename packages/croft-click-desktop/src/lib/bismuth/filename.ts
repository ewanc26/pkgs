/** Windows reserves these names whatever the extension. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/** A safe file name for a record key. Record keys may contain `:`, which Windows refuses. */
export function markdownFileName(rkey: string): string {
	let stem = rkey.replace(/[^A-Za-z0-9._~-]/g, '_').slice(0, 200) || 'document';
	if (stem.startsWith('.') || RESERVED.test(stem)) stem = `_${stem}`;
	return `${stem}.md`;
}
