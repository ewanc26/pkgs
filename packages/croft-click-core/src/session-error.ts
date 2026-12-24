/** XRPC error names that mean the credentials were refused, not the write. */
const SESSION_ERRORS = new Set(['ExpiredToken', 'InvalidToken', 'AuthenticationRequired', 'AccountTakedown']);

export const SESSION_LOST_MESSAGE =
  'The PDS kept refusing this sign-in and it could not be renewed. ' +
  'Progress is saved; wait a while, sign in again, then re-run the import to resume.';

/**
 * A failed refresh may be a passing fault, so the same batch is tried again
 * after each of these waits before the import gives up.
 */
export const SESSION_RETRY = { delaysMs: [60_000, 120_000] };

/**
 * The OAuth client leaves its errors named `Error`, and class names do not
 * survive minifying, so they are recognised by their fields: the session
 * errors carry the account in `sub`, a token endpoint refusal an `errorDescription`.
 */
function isOAuthError(err: any): boolean {
  return (err instanceof Error && typeof (err as any).sub === 'string') || 'errorDescription' in err;
}

/**
 * Whether a failed call means the session is unusable. Every later write would
 * fail the same way, and each one would ask the PDS for another token.
 */
export function isSessionError(err: unknown): boolean {
  let current = err as any;
  for (let depth = 0; typeof current === 'object' && current && depth < 5; depth++, current = current.cause) {
    // `Logged out` is what a password session throws once a refresh has destroyed it.
    if (current.status === 401 || SESSION_ERRORS.has(current.error) || current.message === 'Logged out') return true;
    if (isOAuthError(current)) return true;
  }
  return false;
}

/**
 * Wait before retry number `attempt` (from 0). Returns false when no retries
 * are left, and returns early when the import is cancelled.
 */
export async function waitForSessionRetry(attempt: number, isCancelled: () => boolean): Promise<boolean> {
  const delay = SESSION_RETRY.delaysMs[attempt];
  if (delay === undefined) return false;
  const end = Date.now() + delay;
  while (!isCancelled() && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(50, end - Date.now())));
  }
  return true;
}
