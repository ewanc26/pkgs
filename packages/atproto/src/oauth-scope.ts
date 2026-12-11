/**
 * OAuth scope sets, for apps that share one OAuth client.
 *
 * The croft.click tools all run on one origin, so they share the browser's
 * session store: a session one tool signed in with is restored by the others.
 * Each tool checks that the restored session's scope covers what it needs,
 * and if not, signs in again asking for both.
 */

function tokens(scope: string | undefined): string[] {
  return (scope ?? '').split(/\s+/).filter(Boolean);
}

/** Whether a granted token covers a wanted one. */
function tokenCovers(granted: string, wanted: string): boolean {
  if (granted === wanted) return true;
  // `transition:generic` is the old full-access scope: it covers any repo or blob write.
  if (granted === 'transition:generic') return wanted.startsWith('repo:') || wanted.startsWith('blob:');
  if (granted === 'repo:*') return wanted.startsWith('repo:');
  if (granted.startsWith('blob:') && wanted.startsWith('blob:')) {
    const [gType, gSub] = granted.slice(5).split('/');
    const [wType, wSub] = wanted.slice(5).split('/');
    return (gType === '*' || gType === wType) && (gSub === '*' || gSub === wSub);
  }
  return false;
}

/** Whether every token in `wanted` is covered by `granted`. */
export function scopeCovers(granted: string | undefined, wanted: string): boolean {
  const have = tokens(granted);
  return tokens(wanted).every((w) => have.some((g) => tokenCovers(g, w)));
}

/** The union of scopes, in order, without repeats. */
export function mergeScopes(...scopes: (string | undefined)[]): string {
  return [...new Set(scopes.flatMap(tokens))].join(' ');
}
