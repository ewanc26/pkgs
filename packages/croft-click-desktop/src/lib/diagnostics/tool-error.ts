import { isSessionError } from '@ewanc26/croft-click-core';
import { describeError, sanitizeText, type UiError } from './report';

/**
 * `describeError` is worded for sign-in and imports, so only use it for account
 * lookup, network and sign-in failures. Anything else is shown as it is.
 */
export function describeToolError(error: unknown, tool: string): UiError {
	const described = describeError(error, tool);
	const message = error instanceof Error ? error.message : String(error);
	// Anchored, so that a file or folder name cannot match.
	if (
		isSessionError(error) ||
		/^(could not find that account|failed to fetch$|load failed|networkerror)/i.test(message)
	) {
		return described;
	}
	return { ...described, plain: `${tool} could not finish: ${sanitizeText(message)}` };
}
