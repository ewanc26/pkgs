import { describe, expect, it } from 'vitest';
import { buildDiagnostics, describeError, errorDetails, sanitizeText } from './report';

const JWT =
	'eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJkaWQ6cGxjOmFsaWNlIiwiaWF0IjoxfQ.c2lnbmF0dXJl';

describe('diagnostics', () => {
	it('redacts tokens, headers, query values and private keys', () => {
		const raw = [
			`Authorization: Bearer ${JWT}`,
			`DPoP ${JWT}`,
			`access_token=supersecrettoken&state=abc123`,
			'{"refresh_token":"refresh-value","password":"hunter2"}',
			'-----BEGIN PRIVATE KEY-----abc-----END PRIVATE KEY-----',
			'a'.repeat(80)
		].join('\n');
		const clean = sanitizeText(raw);
		expect(clean).not.toContain(JWT);
		expect(clean).not.toContain('supersecrettoken');
		expect(clean).not.toContain('abc123');
		expect(clean).not.toContain('refresh-value');
		expect(clean).not.toContain('hunter2');
		expect(clean).not.toContain('BEGIN PRIVATE KEY');
		expect(clean).not.toContain('a'.repeat(80));
		expect(clean).toContain('[redacted]');
	});

	it('never includes tokens in copied diagnostics', () => {
		const error = new Error(`token exchange failed for ${JWT} access_token=leakme`);
		const report = buildDiagnostics({
			appVersion: '0.1.0',
			platform: 'macOS arm64',
			tool: 'malachite',
			step: 'sign-in',
			error
		});
		expect(report).toContain('croft.click desktop diagnostics');
		expect(report).toContain('App version: 0.1.0');
		expect(report).not.toContain(JWT);
		expect(report).not.toContain('leakme');
	});

	it('gives plain-language messages with sanitised technical detail', () => {
		const network = describeError(new TypeError('Failed to fetch'));
		expect(network.plain).toContain('internet connection');
		expect(network.technical).toContain('TypeError');

		const port = describeError(new Error('Port 8770 is already in use'));
		expect(port.plain).toContain('port is already in use');

		const cancelled = describeError(new Error('Sign-in was cancelled.'));
		expect(cancelled.plain).toContain('cancelled');

		const denied = describeError(new Error('OAuthCallbackError: access_denied'));
		expect(denied.plain).toContain('Access was not granted');

		const file = describeError(new SyntaxError('Unexpected token < in JSON at position 0'));
		expect(file.plain).toContain('could not be read as an export');

		const keychain = describeError(new Error('keychain item could not be saved'));
		expect(keychain.plain).toContain('keychain');

		const fallback = describeError(new Error('something unusual'), 'Malachite');
		expect(fallback.plain).toContain('Malachite');
	});

	it('sanitises error details including causes', () => {
		const error = new Error('outer', { cause: new Error('inner password=secret') });
		const details = errorDetails(error);
		expect(details).toContain('Caused by');
		expect(details).not.toContain('secret');
	});
});
