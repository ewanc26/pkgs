export interface UiError {
	/** Plain-language sentence shown to the user. */
	plain: string;
	/** Sanitised technical detail, hidden behind an expander. */
	technical: string;
}

export interface DiagnosticsContext {
	appVersion: string;
	platform: string;
	tool: string;
	step: string;
	error: unknown;
}

const REDACTED = '[redacted]';

/**
 * Remove anything that could be a token, key or password from text that may
 * be shown or copied. File contents and app logs are never passed here.
 */
export function sanitizeText(input: string): string {
	let text = String(input ?? '');
	// PEM private keys.
	text = text.replace(
		/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
		'[redacted private key]'
	);
	// JWTs (access tokens, refresh tokens, DPoP proofs, ID tokens).
	text = text.replace(/\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*/g, REDACTED);
	// Authorization header values.
	text = text.replace(/\b(Bearer|DPoP)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${REDACTED}`);
	// key=value pairs in query strings or log messages.
	text = text.replace(
		/\b(access_token|refresh_token|id_token|token|password|passwd|secret|api[_-]?key|authorization|dpop|code|state|verifier)=([^&\s"',;]+)/gi,
		`$1=${REDACTED}`
	);
	// JSON fields with secret names.
	text = text.replace(
		/("(?:access_token|refresh_token|id_token|token|password|secret|api[_-]?key|authorization|dpop|code|state|verifier)"\s*:\s*")[^"]*"/gi,
		`$1${REDACTED}"`
	);
	// Long opaque base64url strings that look like keys or tokens.
	text = text.replace(/\b[A-Za-z0-9_-]{60,}\b/g, REDACTED);
	return text;
}

export function errorDetails(error: unknown): string {
	if (error instanceof Error) {
		const parts = [`${error.name}: ${error.message}`];
		if (error.stack) parts.push(error.stack);
		const cause = (error as Error & { cause?: unknown }).cause;
		if (cause && cause !== error) {
			parts.push(
				`Caused by: ${cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause)}`
			);
		}
		return sanitizeText(parts.join('\n'));
	}
	return sanitizeText(String(error));
}

function technicalMessage(error: unknown): string {
	if (error instanceof Error) {
		const cause = (error as Error & { cause?: unknown }).cause;
		const causeText = cause instanceof Error ? ` ${cause.message}` : '';
		return `${error.message}${causeText}`;
	}
	return String(error);
}

/** Turn any thrown value into a plain-language message plus technical detail. */
export function describeError(error: unknown, tool = 'croft.click'): UiError {
	const message = technicalMessage(error);
	const lower = message.toLowerCase();
	const technical = errorDetails(error);

	if (
		lower.includes('port 8770 is already in use') ||
		(lower.includes('port') && lower.includes('already in use'))
	) {
		return {
			plain: 'The sign-in port is already in use by another app. Close it and try again.',
			technical
		};
	}
	if (lower.includes('cancelled') || lower.includes('canceled')) {
		return { plain: 'The action was cancelled.', technical };
	}
	if (lower.includes('timed out waiting for the browser')) {
		return {
			plain: 'The browser did not finish signing in within five minutes. Try again.',
			technical
		};
	}
	if (lower.includes('access_denied') || lower.includes('authorization was denied')) {
		return {
			plain: 'Access was not granted in your browser. Try again and approve the request.',
			technical
		};
	}
	if (
		lower.includes('cookie') ||
		lower.includes('storage access') ||
		lower.includes('third-party')
	) {
		return {
			plain:
				'Your browser blocked the sign-in page from saving session data. Allow cookies for your sign-in server and try again, or sign in with a different browser.',
			technical
		};
	}
	if (
		lower.includes('could not find that account') ||
		lower.includes('resolve') ||
		lower.includes('unable to resolve')
	) {
		return {
			plain: 'We could not find that handle or DID. Check the spelling and try again.',
			technical
		};
	}
	if (
		lower.includes('failed to fetch') ||
		lower.includes('networkerror') ||
		lower.includes('network request failed') ||
		lower.includes('load failed') ||
		lower.includes('econnrefused') ||
		lower.includes('timed out') ||
		lower.includes('offline')
	) {
		return {
			plain: 'Could not reach the server. Check your internet connection and try again.',
			technical
		};
	}
	if (
		lower.includes('keychain') ||
		lower.includes('credential') ||
		lower.includes('secret service') ||
		lower.includes('keyring')
	) {
		return {
			plain:
				'The system keychain could not be used. Unlock your keychain or sign-in keyring and try again.',
			technical
		};
	}
	if (
		lower.includes('not valid json') ||
		lower.includes('unexpected token') ||
		lower.includes('unexpected end of json') ||
		lower.includes('utf-8') ||
		lower.includes('not a ') ||
		lower.includes('unsupported file') ||
		lower.includes('could not be read')
	) {
		return {
			plain:
				'That file could not be read as an export. Check that you picked the right file and try again.',
			technical
		};
	}
	if (
		lower.includes('scope') ||
		lower.includes('permission') ||
		lower.includes('forbidden') ||
		lower.includes('unauthorized') ||
		lower.includes('401') ||
		lower.includes('403')
	) {
		return {
			plain:
				'Your account did not allow this action. Sign out and sign in again, and approve every permission requested.',
			technical
		};
	}
	if (lower.includes('session') || lower.includes('expired') || lower.includes('revoked')) {
		return {
			plain: 'Your saved sign-in has expired or was revoked. Sign in again.',
			technical
		};
	}
	if (lower.includes('rocksky') && lower.includes('sign in')) {
		return {
			plain:
				'This sign-in does not allow writing Rocksky scrobbles yet. Sign out and sign in again to grant it.',
			technical
		};
	}
	return {
		plain: `Something went wrong in ${tool}. Try again, and copy the diagnostics if you need help.`,
		technical
	};
}

/** Build a support report. Never pass tokens, file contents or logs here. */
export function buildDiagnostics(context: DiagnosticsContext): string {
	const lines = [
		'croft.click desktop diagnostics',
		`App version: ${context.appVersion}`,
		`Platform: ${context.platform}`,
		`Tool: ${context.tool}`,
		`Step: ${context.step}`,
		`Time: ${new Date().toISOString()}`,
		'',
		'Error:',
		errorDetails(context.error)
	];
	return sanitizeText(lines.join('\n'));
}
