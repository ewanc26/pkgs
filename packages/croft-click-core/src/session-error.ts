/** XRPC error names that mean the credentials were refused, not the write. */
const SESSION_ERRORS = new Set(['ExpiredToken', 'InvalidToken', 'AuthenticationRequired', 'AccountTakedown']);

/** Error classes the OAuth client throws when it cannot supply a token. */
const SESSION_ERROR_NAMES = new Set(['TokenRefreshError', 'TokenInvalidError', 'TokenRevokedError', 'SessionExpiredError']);

export const SESSION_LOST_MESSAGE =
  'The PDS no longer accepts this sign-in and it could not be renewed. ' +
  'Progress is saved; wait a while, sign in again, then re-run the import to resume.';

/**
 * Whether a failed call means the session is unusable. Every later write would
 * fail the same way, and each one would ask the PDS for another token.
 */
export function isSessionError(err: unknown): boolean {
  let current = err as any;
  for (let depth = 0; current && depth < 5; depth++, current = current.cause) {
    if (current.status === 401 || SESSION_ERRORS.has(current.error) || SESSION_ERROR_NAMES.has(current.name)) {
      return true;
    }
  }
  return false;
}
