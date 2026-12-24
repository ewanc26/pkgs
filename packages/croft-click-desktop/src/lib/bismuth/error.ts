import { describeError, sanitizeText, type UiError } from '../diagnostics/report';

/**
 * `describeError` is worded for sign-in and imports, so only use it for account
 * lookup and network failures. Anything else is shown as it is.
 */
export function describeBismuthError(error: unknown): UiError {
	const described = describeError(error, 'Bismuth');
	const message = error instanceof Error ? error.message : String(error);
	if (/^could not find that account|failed to fetch$|load failed|networkerror/i.test(message)) {
		return described;
	}
	return { ...described, plain: `Bismuth could not finish: ${sanitizeText(message)}` };
}
