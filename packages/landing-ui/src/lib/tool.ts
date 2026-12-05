/**
 * Types shared by the tool components: what a tool offers, the outcomes of a
 * run and its log lines. They match the CLIs' `@ewanc26/tui` wording so a tool
 * reads the same in the terminal and on the web.
 */
import type { Component } from 'svelte';

/** One thing a tool offers, e.g. a source platform or a mode. */
export interface ToolOffering<T extends string = string> {
	value: T;
	label: string;
	hint?: string;
	/** Heading it is listed under, e.g. "Import". */
	group?: string;
	icon?: Component<{ size?: number }>;
}

/** What happens once records are converted (the CLIs' `chooseOutcome`). */
export type Outcome = 'preview' | 'file' | 'publish';

export type LogLevel = 'debug' | 'info' | 'success' | 'progress' | 'warn' | 'error' | 'section';

export interface LogEntry {
	level: LogLevel | string;
	message: string;
	/** Milliseconds since the epoch; shown as a time when present. */
	timestamp?: number;
}

/**
 * The outcome choices. The labels match the CLIs' `chooseOutcome`; the hints
 * describe what the web apps do (they sign in first and publish on the click).
 */
export function outcomeOptions(target: string, { file = true }: { file?: boolean } = {}) {
	return [
		{ value: 'preview' as const, label: 'Preview', hint: 'See what would be written; nothing is sent' },
		...(file ? [{ value: 'file' as const, label: 'Save as a JSON file', hint: 'Download the converted records' }] : []),
		{ value: 'publish' as const, label: `Publish to ${target}`, hint: 'Write them to your account' }
	];
}
