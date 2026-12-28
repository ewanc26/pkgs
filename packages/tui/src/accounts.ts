/**
 * Signing in, the same way in every CLI: --login, --logout and --accounts,
 * choosing which saved account to use, and signing in again in the browser
 * when a saved sign-in has expired.
 *
 * Works with any store shaped like croft-click-core's `createCliOAuth()`,
 * without depending on it.
 */
import { log } from './log.js';
import { input, isNonInteractive, NonInteractiveError, select } from './prompt.js';
import { getTui } from './session.js';

export interface Account {
  did: string;
  handle?: string;
}

export interface SignedIn<C> extends Account {
  client: C;
}

/** A saved-sign-in store, e.g. `createCliOAuth()` from croft-click-core. */
export interface AccountStore<S extends SignedIn<unknown>> {
  readonly storePath: string;
  login(identifier: string, options?: { onAuthUrl?: (url: string) => void }): Promise<S>;
  restore(identifier?: string): Promise<S | null>;
  listAccounts(): Promise<Account[]>;
  logout(identifier?: string): Promise<string | null>;
}

export function accountName(account: Account): string {
  return account.handle ?? account.did;
}

/** Sign in through the browser, showing the URL in case none opens. */
export async function browserSignIn<S extends SignedIn<unknown>>(store: AccountStore<S>, handle: string): Promise<S> {
  const tui = getTui();
  log.progress(`Opening your browser to sign in as ${handle}…`);
  try {
    const session = await store.login(handle, {
      onAuthUrl: (url) => {
        // Full screen wraps the log itself, which would break the address when
        // copied: there it is also a link (OSC 8), whole on every row.
        const shown = tui?.fullScreen ? `\u001b]8;;${url}\u0007${url}\u001b]8;;\u0007` : url;
        log.info(`If your browser doesn't open, visit:\n  ${shown}`);
        tui?.status('Waiting for you to approve the sign-in in your browser…');
      },
    });
    log.success(`Signed in as ${accountName(session)}. Saved to ${store.storePath}; it refreshes automatically.`);
    return session;
  } finally {
    tui?.status(null);
  }
}

function isExpired(error: unknown): error is Error & Account {
  return error instanceof Error && error.name === 'SessionExpiredError';
}

/**
 * A signed-in session: the saved one for `handle` (or the only saved one),
 * otherwise, with someone at the terminal, a choice of account and a browser
 * sign-in. In non-interactive runs a missing sign-in is an error naming the
 * command to run.
 */
export async function signIn<S extends SignedIn<unknown>>(
  store: AccountStore<S>,
  program: string,
  handle?: string,
): Promise<S> {
  const interactive = Boolean(getTui()) || !isNonInteractive();

  // Several saved accounts and none named: let the person choose.
  if (!handle && interactive) {
    const accounts = await store.listAccounts();
    if (accounts.length > 1) handle = await chooseAccount(accounts);
  }

  try {
    const saved = await store.restore(handle);
    if (saved) {
      log.info(`Signed in as ${accountName(saved)}`);
      return saved;
    }
  } catch (error) {
    if (!isExpired(error) || !interactive) throw error;
    log.warn(error.message);
    return browserSignIn(store, error.handle ?? error.did);
  }

  if (!interactive) {
    throw new NonInteractiveError(
      'Which account?',
      handle
        ? `No saved sign-in for ${handle}. Run ${program} --login --handle ${handle} first.`
        : `Not signed in. Run ${program} --login --handle <your.handle> first.`,
    );
  }
  return browserSignIn(store, handle ?? (await askHandle()));
}

const ANOTHER = '\0another';

/** Pick a saved account, or type a handle for another one. */
async function chooseAccount(accounts: Account[]): Promise<string> {
  const choice = await select('Which account?', [
    ...accounts.map((a) => ({ value: a.did, label: accountName(a), hint: a.handle ? a.did : undefined })),
    { value: ANOTHER, label: 'Another account', hint: 'Sign in through your browser' },
  ]);
  return choice === ANOTHER ? askHandle() : choice;
}

function askHandle(): Promise<string> {
  return input('Your handle (e.g. alice.bsky.social):', {
    validate: (value) => (value.trim() ? null : 'Enter your handle'),
    flag: '--handle',
  }).then((value) => value.trim());
}

/**
 * Carry out --login, --logout or --accounts if one was given. Returns whether
 * it did, so the caller can stop there.
 */
export async function runAccountCommand<S extends SignedIn<unknown>>(
  store: AccountStore<S>,
  program: string,
  values: { login?: unknown; logout?: unknown; accounts?: unknown; handle?: unknown },
): Promise<boolean> {
  const handle = typeof values.handle === 'string' && values.handle ? values.handle : undefined;

  if (values.login) {
    await browserSignIn(store, handle ?? (await askHandle()));
    return true;
  }

  if (values.accounts) {
    const accounts = await store.listAccounts();
    if (accounts.length === 0) log.info(`Not signed in. Run ${program} --login --handle <your.handle>.`);
    for (const account of accounts) log.raw(`  ${accountName(account)}${account.handle ? `  (${account.did})` : ''}`);
    return true;
  }

  if (values.logout) {
    const accounts = await store.listAccounts();
    if (accounts.length === 0) {
      log.info('Not signed in.');
      return true;
    }
    let target = handle;
    if (!target && accounts.length > 1) {
      target = await select(
        'Sign out which account?',
        accounts.map((a) => ({ value: a.did, label: accountName(a) })),
        { flag: '--handle' },
      );
    }
    const removed = await store.logout(target);
    if (removed) log.success(`Signed out ${accountName(accounts.find((a) => a.did === removed) ?? { did: removed })}`);
    else log.info(`No saved sign-in for ${target}`);
    return true;
  }

  return false;
}
