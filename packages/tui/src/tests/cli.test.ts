import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { allOptions, CliUsageError, parseCli, renderHelp, runCli, standardOptions, type CliSpec } from '../cli.js';
import { getLogger, levelFromFlags, Logger, LogLevel, setGlobalLogger } from '../log.js';
import { confirm, input, isNonInteractive, NonInteractiveError, select, setProgramName } from '../prompt.js';
import { setTui } from '../session.js';
import type { Tui } from '../index.js';

const spec: CliSpec = {
  name: 'demo',
  summary: 'Does a demo thing',
  version: '1.2.3',
  usage: ['-i <path> [options]'],
  options: [
    standardOptions.input('Export to read'),
    standardOptions.dryRun(),
    { name: 'mode', short: 'm', type: 'string', value: 'mode', description: 'What to do', group: 'Import', aliases: ['kind'] },
  ],
  signIn: true,
  examples: [{ note: 'Sign in', command: 'demo --login --handle you.test' }],
};

const strip = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '');

describe('parseCli', () => {
  it('ignores the separator that pnpm forwards before the flags', () => {
    const { values } = parseCli(spec, ['--', '--login', '--handle', 'you.test']);
    assert.deepEqual(values, { handle: 'you.test', login: true });
  });

  it('adds the general and sign-in flags to every tool', () => {
    const { values } = parseCli(spec, ['-i', 'a.csv', '--dry-run', '-v', '--handle', 'you.test', '--login', '-h']);
    assert.deepEqual(values, { input: 'a.csv', 'dry-run': true, verbose: true, handle: 'you.test', login: true, help: true });
  });

  it('accepts old spellings under the new name, with a notice', () => {
    const { values, notices } = parseCli(spec, ['--oauth-login', '--list-sessions', '--kind', 'x']);
    assert.deepEqual(values, { login: true, accounts: true, mode: 'x' });
    assert.deepEqual(notices, ['--oauth-login is now --login.', '--list-sessions is now --accounts.', '--kind is now --mode.']);
  });

  it('explains a removed flag instead of calling it unknown', () => {
    assert.throws(() => parseCli(spec, ['-p', 'secret']), (e: Error) => e instanceof CliUsageError && /no longer supported/.test(e.message));
  });

  it('reports an unknown flag as a usage error', () => {
    assert.throws(() => parseCli(spec, ['--nope']), CliUsageError);
  });

  it('refuses a spec whose short flags collide', () => {
    assert.throws(() => allOptions({ ...spec, options: [{ name: 'very', short: 'v', type: 'boolean', description: '' }] }), /-v is used by more than one/);
  });
});

describe('renderHelp', () => {
  const help = strip(renderHelp(spec));

  it('lists the tool’s groups before sign-in and general', () => {
    const order = ['Usage:', 'Options:', 'Import:', 'Sign-in:', 'General:', 'Examples:', 'Support:'].map((h) => help.indexOf(h));
    assert.ok(order.every((at) => at >= 0), help);
    assert.deepEqual([...order].sort((a, b) => a - b), order);
  });

  it('shows flags in one style and hides removed ones', () => {
    assert.match(help, /-i, --input <path>\s+Export to read/);
    assert.match(help, /^\s+--dry-run\s+Show what would happen/m);
    assert.match(help, /-h, --help\s+Show this help/);
    assert.doesNotMatch(help, /--password|oauth-login/);
    assert.match(help, /demo -i <path> \[options\]/);
  });
});

describe('runCli', () => {
  afterEach(() => {
    process.exitCode = undefined;
    setGlobalLogger(new Logger());
  });

  async function capture(fn: () => Promise<void>) {
    const lines: string[] = [];
    const original = { log: console.log, error: console.error, warn: console.warn };
    console.log = console.error = console.warn = (...args: unknown[]) => void lines.push(strip(args.join(' ')));
    try {
      await fn();
    } finally {
      Object.assign(console, original);
    }
    return lines.join('\n');
  }

  it('answers --version and --help without running', async () => {
    let ran = false;
    assert.equal(await capture(() => runCli(spec, async () => void (ran = true), ['--version'])), '1.2.3');
    assert.match(await capture(() => runCli(spec, async () => void (ran = true), ['--help'])), /Usage:/);
    assert.equal(ran, false);
  });

  it('exits 2 on usage errors and 1 on failures, with one message', async () => {
    const usage = await capture(() => runCli(spec, async () => {}, ['--nope']));
    assert.equal(process.exitCode, 2);
    assert.match(usage, /demo: .*--nope[\s\S]*Run demo --help/);

    const failed = await capture(() => runCli(spec, async () => { throw new Error('boom'); }, []));
    assert.equal(process.exitCode, 1);
    assert.match(failed, /✖ boom/);
  });

  it('sets the log level from --quiet / --verbose', async () => {
    await runCli(spec, async () => assert.equal(getLogger().getLevel(), LogLevel.WARN), ['-q']);
    await runCli(spec, async () => assert.equal(getLogger().getLevel(), LogLevel.DEBUG), ['-v']);
  });
});

describe('Logger', () => {
  it('maps flags to levels', () => {
    assert.equal(levelFromFlags({}), LogLevel.INFO);
    assert.equal(levelFromFlags({ quiet: true }), LogLevel.WARN);
    assert.equal(levelFromFlags({ verbose: true, quiet: true }), LogLevel.DEBUG);
  });

  it('writes uncoloured lines to its log file', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tui-log-'));
    const logger = new Logger(LogLevel.SILENT);
    const file = logger.enableFileLogging(dir, 'demo')!;
    logger.warn('careful');
    logger.closeLogFile();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const text = fs.readFileSync(file, 'utf-8');
    assert.match(path.basename(file), /^demo-/);
    // Lines below the level are left out of the file too.
    assert.doesNotMatch(text, /careful/);
    const verbose = new Logger(LogLevel.DEBUG);
    const file2 = verbose.enableFileLogging(dir, 'demo2')!;
    const original = console.warn;
    console.warn = () => {};
    verbose.warn('\x1b[31mcareful\x1b[0m');
    console.warn = original;
    verbose.closeLogFile();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.match(fs.readFileSync(file2, 'utf-8'), /\[WARN\] careful$/m);
  });
});

describe('prompts', () => {
  afterEach(() => setTui(null));

  it('detects non-interactive runs', () => {
    assert.equal(isNonInteractive(['node', 'x', '--non-interactive'], {}, { isTTY: true }), true);
    assert.equal(isNonInteractive(['node', 'x'], { CI: '1' }, { isTTY: true }), true);
    assert.equal(isNonInteractive(['node', 'x'], {}, { isTTY: false }), true);
    assert.equal(isNonInteractive(['node', 'x'], {}, { isTTY: true }), false);
  });

  it('refuses to ask when nobody can answer, naming the flag', async () => {
    setProgramName('demo');
    // Tests run without a terminal, so this is non-interactive.
    await assert.rejects(input('Handle?', { flag: '--handle' }), (e: Error) => e instanceof NonInteractiveError && /demo needs an answer to "Handle\?".*Pass --handle/.test(e.message));
    await assert.rejects(confirm('Sure?'), NonInteractiveError);
  });

  it('asks through the interface when it is running', async () => {
    setTui({
      select: async (_m: string, options: Array<{ value: unknown }>) => options[1]!.value,
      confirm: async () => true,
      input: async () => 'typed',
    } as unknown as Tui);
    assert.equal(await select('Pick', [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]), 'b');
    assert.equal(await confirm('Sure?'), true);
    assert.equal(await input('Name?'), 'typed');
  });
});

describe('packageVersion', () => {
  it('reads the nearest package.json', async () => {
    const { packageVersion } = await import('../cli.js');
    const own = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf-8')).version;
    assert.equal(packageVersion(import.meta.url), own);
  });
});
