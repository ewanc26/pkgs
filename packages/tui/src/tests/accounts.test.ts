import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runAccountCommand, signIn, type Account, type AccountStore, type SignedIn } from '../accounts.js';
import { Logger, LogLevel, setGlobalLogger } from '../log.js';
import { NonInteractiveError } from '../prompt.js';
import { setTui } from '../session.js';
import type { Tui } from '../index.js';

type Session = SignedIn<string>;

function fakeStore(accounts: Account[], options: { expired?: string } = {}) {
  const calls: string[] = [];
  const store: AccountStore<Session> = {
    storePath: '/tmp/oauth.json',
    async login(identifier) {
      calls.push(`login ${identifier}`);
      return { did: 'did:plc:new', handle: identifier, client: 'fresh' };
    },
    async restore(identifier) {
      calls.push(`restore ${identifier ?? ''}`);
      const found = identifier
        ? accounts.find((a) => a.did === identifier || a.handle === identifier)
        : accounts.length === 1 ? accounts[0] : undefined;
      if (found && found.did === options.expired) {
        throw Object.assign(new Error('expired'), { name: 'SessionExpiredError', did: found.did, handle: found.handle });
      }
      return found ? { ...found, client: 'saved' } : null;
    },
    async listAccounts() {
      return accounts;
    },
    async logout(identifier) {
      calls.push(`logout ${identifier ?? ''}`);
      return identifier ?? accounts[0]?.did ?? null;
    },
  };
  return { store, calls };
}

function scriptedTui(answers: unknown[]) {
  const asked: string[] = [];
  setTui({
    select: async (message: string) => (asked.push(message), answers.shift()),
    input: async (message: string) => (asked.push(message), answers.shift()),
    confirm: async (message: string) => (asked.push(message), answers.shift()),
    status: () => {},
  } as unknown as Tui);
  return asked;
}

describe('signIn', () => {
  setGlobalLogger(new Logger(LogLevel.SILENT));
  afterEach(() => setTui(null));

  it('uses the only saved account', async () => {
    const { store } = fakeStore([{ did: 'did:plc:a', handle: 'a.test' }]);
    assert.equal((await signIn(store, 'demo')).client, 'saved');
  });

  it('fails without asking when nobody can answer, naming the command', async () => {
    const { store } = fakeStore([]);
    await assert.rejects(signIn(store, 'demo'), (e: Error) => e instanceof NonInteractiveError && /Run demo --login --handle/.test(e.message));
  });

  it('lets a person choose between several accounts', async () => {
    const { store } = fakeStore([{ did: 'did:plc:a', handle: 'a.test' }, { did: 'did:plc:b' }]);
    const asked = scriptedTui(['did:plc:b']);
    const session = await signIn(store, 'demo');
    assert.equal(session.did, 'did:plc:b');
    assert.deepEqual(asked, ['Which account?']);
  });

  it('asks for a handle and signs in when nothing is saved', async () => {
    const { store, calls } = fakeStore([]);
    scriptedTui(['me.test']);
    assert.equal((await signIn(store, 'demo')).client, 'fresh');
    assert.ok(calls.includes('login me.test'));
  });

  it('signs in again when the saved sign-in has expired', async () => {
    const { store, calls } = fakeStore([{ did: 'did:plc:a', handle: 'a.test' }], { expired: 'did:plc:a' });
    scriptedTui([]);
    assert.equal((await signIn(store, 'demo')).client, 'fresh');
    assert.ok(calls.includes('login a.test'));
  });

  it('reports an expired sign-in when nobody can answer', async () => {
    const { store } = fakeStore([{ did: 'did:plc:a' }], { expired: 'did:plc:a' });
    await assert.rejects(signIn(store, 'demo'), /expired/);
  });
});

describe('runAccountCommand', () => {
  afterEach(() => setTui(null));

  it('does nothing without an account flag', async () => {
    assert.equal(await runAccountCommand(fakeStore([]).store, 'demo', {}), false);
  });

  it('signs in with --login --handle', async () => {
    const { store, calls } = fakeStore([]);
    assert.equal(await runAccountCommand(store, 'demo', { login: true, handle: 'me.test' }), true);
    assert.deepEqual(calls, ['login me.test']);
  });

  it('asks which account to sign out when several are saved', async () => {
    const { store, calls } = fakeStore([{ did: 'did:plc:a' }, { did: 'did:plc:b' }]);
    scriptedTui(['did:plc:b']);
    await runAccountCommand(store, 'demo', { logout: true });
    assert.deepEqual(calls, ['logout did:plc:b']);
  });
});
