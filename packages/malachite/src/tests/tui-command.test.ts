import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ENTER_SCREEN = '\u001b[?1049h';
const LEAVE_SCREEN = '\u001b[?1049l';

describe('malachite tui', () => {
  const dir = mkdtempSync(join(tmpdir(), 'malachite-tui-'));
  after(() => rmSync(dir, { recursive: true }));

  /** Run the command line, at a pretended terminal unless `piped`. */
  function run(argv: string[], { input = '', piped = false } = {}) {
    const script = join(dir, 'run.mjs');
    const out = join(dir, 'run.log');
    writeFileSync(
      script,
      `import { runCLI } from ${JSON.stringify(new URL('../lib/cli.js', import.meta.url).href)};
${piped ? '' : `Object.assign(process.stdin, { isTTY: true, setRawMode() { return this; } });
Object.assign(process.stdout, { isTTY: true, columns: 100, rows: 30 });`}
process.argv.push(...${JSON.stringify(argv)}); // --non-interactive is read from here
await runCLI();
`,
    );
    const fd = openSync(out, 'w');
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: dir, USERPROFILE: dir, EWANC26_STATE_DIR: join(dir, 'state'), TERM: 'xterm-256color', NO_PROGRAM_STATUS: '1' };
    delete env.CI;
    const { status } = spawnSync(process.execPath, [script], { input, env, stdio: ['pipe', fd, fd], timeout: 30_000 });
    closeSync(fd);
    return { status, output: readFileSync(out, 'utf8') };
  }

  it('shows the menu on the full screen and restores the terminal on Ctrl+C', () => {
    const { status, output } = run(['tui'], { input: '\u0003' });
    assert.equal(status, 130);
    assert.match(output, /what would you like to do/);
    assert.ok(output.includes(ENTER_SCREEN) && output.includes(LEAVE_SCREEN));
    assert.ok(output.lastIndexOf(LEAVE_SCREEN) > output.lastIndexOf(ENTER_SCREEN));
  });

  it('leaves the plain command off the full screen', () => {
    const { status, output } = run([], { input: '\u0003' });
    assert.equal(status, 130);
    assert.match(output, /what would you like to do/);
    assert.ok(!output.includes(ENTER_SCREEN));
  });

  it('takes the usual options, and prints what it did after closing', () => {
    const { status, output } = run(['tui', '--clear-all-caches']);
    assert.equal(status, 0);
    assert.ok(output.lastIndexOf('All caches cleared') > output.lastIndexOf(LEAVE_SCREEN));
    assert.ok(output.includes(ENTER_SCREEN));
  });

  it('allows for the -- that pnpm passes on', () => {
    const { status, output } = run(['--', 'tui', '--clear-all-caches']);
    assert.equal(status, 0);
    assert.ok(output.includes(ENTER_SCREEN));
  });

  for (const [name, argv, options] of [
    ['piped', ['tui'], { piped: true }],
    ['--no-tui --non-interactive', ['tui', '--no-tui', '--non-interactive'], {}],
  ] as const) {
    it(`falls back to plain text (${name})`, () => {
      const { status, output } = run([...argv], options);
      assert.equal(status, 2);
      assert.match(output, /Nothing to do/);
      assert.ok(!output.includes(ENTER_SCREEN));
    });
  }
});
