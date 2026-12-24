import {
	createPdsBlobResolver,
	listRecords,
	recordToMarkdown,
	rkeyFromUri
} from '@ewanc26/bismuth/browser';
import { markdownFileName } from './filename';

export interface Publication {
	uri: string;
	name: string;
	url: string;
}

export interface ConvertedDocument {
	fileName: string;
	title: string;
	markdown: string;
	warning?: string;
}

export interface PublicationDocuments {
	converted: ConvertedDocument[];
	failed: { title: string; reason: string }[];
}

function text(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

/** Different record keys can give one file name, and some disks ignore case. */
function uniqueName(rkey: string, taken: Set<string>): string {
	const base = markdownFileName(rkey);
	let name = base;
	for (let n = 2; taken.has(name.toLowerCase()); n++) name = base.replace(/\.md$/, `-${n}.md`);
	taken.add(name.toLowerCase());
	return name;
}

/** The account's standard.site publications. Public data; no sign-in. */
export async function listPublications(pds: string, did: string): Promise<Publication[]> {
	const records = await listRecords(pds, did, 'site.standard.publication');
	return records.map((record) => ({
		uri: record.uri,
		name: text(record.value.name) || rkeyFromUri(record.uri),
		url: text(record.value.url)
	}));
}

/** Convert every document in one publication. One bad document does not stop the rest. */
export async function convertPublication(
	pds: string,
	did: string,
	publicationUri: string,
	frontmatter: boolean
): Promise<PublicationDocuments> {
	const records = await listRecords(pds, did, 'site.standard.document');
	const blobResolver = createPdsBlobResolver(pds);
	const result: PublicationDocuments = { converted: [], failed: [] };
	const names = new Set<string>();

	for (const record of records) {
		if (record.value.site !== publicationUri) continue;
		const rkey = rkeyFromUri(record.uri);
		const title = text(record.value.title) || rkey;
		try {
			const { markdown, warning } = await recordToMarkdown(record.value, {
				frontmatter,
				sourceDid: did,
				blobResolver
			});
			result.converted.push({ fileName: uniqueName(rkey, names), title, markdown, warning });
		} catch (error) {
			result.failed.push({ title, reason: error instanceof Error ? error.message : String(error) });
		}
	}

	return result;
}
