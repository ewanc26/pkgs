export type IssueCode = 'length' | 'crc' | 'range' | 'style' | 'name' | 'format';

export interface Issue {
	code: IssueCode;
	/** Model path such as `eyes.style`, when the issue concerns one field. */
	path?: string;
	message: string;
	value?: number;
}

export type Result<T> =
	| { ok: true; value: T; warnings: Issue[] }
	| { ok: false; errors: Issue[]; warnings: Issue[] };

export interface ParseOptions {
	/** Strict (default): every issue is an error. Lenient: only a wrong length is fatal. */
	strict?: boolean;
}
