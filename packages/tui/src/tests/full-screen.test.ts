import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { browserSignIn } from '../accounts.js';
import { createTui } from '../index.js';
import { textRows, visibleRange } from '../layout.js';
import { setTui } from '../session.js';

const ENTER_SCREEN = '\u001b[?1049h';
const LEAVE_SCREEN = '\u001b[?1049l';
const tick = () => new Promise((resolve) => setTimeout(resolve, 80));

describe('visibleRange', () => {
  const ten = Array.from({ length: 10 }, () => 1);

  it('shows everything that fits', () => {
    assert.deepEqual(visibleRange(ten, 0, 20), [0, 10]);
  });

  it('keeps the selection inside the window', () => {
    assert.deepEqual(visibleRange(ten, 0, 3), [0, 3]);
    assert.deepEqual(visibleRange(ten, 5, 3), [4, 7]);
    assert.deepEqual(visibleRange(ten, 9, 3), [7, 10]);
  });

  it('keeps the selection even when there is no room', () => {
    assert.deepEqual(visibleRange(ten, 4, -2), [4, 5]);
  });

  it('counts wrapped items', () => {
    assert.deepEqual(visibleRange([2, 2, 2, 2], 0, 5), [0, 2]);
  });
});

describe('textRows', () => {
  it('counts wrapping and line breaks', () => {
    assert.equal(textRows('Pick', 10), 1);
    assert.equal(textRows('a'.repeat(21), 10), 3);
    assert.equal(textRows('Pick\n\none', 10), 3);
  });
});

// Both streams share one file, so the order of screen codes and messages is kept.
describe('full screen in a real process', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tui-'));
  after(() => rmSync(dir, { recursive: true }));

  function run(name: string, body: string, input = '', first = '') {
    const script = join(dir, `${name}.mjs`);
    const log = join(dir, `${name}.log`);
    writeFileSync(
      script,
      `import { createTui } from ${JSON.stringify(new URL('../index.js', import.meta.url).href)};
Object.assign(process.stdin, { isTTY: true, setRawMode() { return this; } });
Object.assign(process.stdout, { isTTY: true, columns: 80, rows: 24 });
const tui = createTui({ fullScreen: true });
${first}
tui.status('working');
await new Promise((resolve) => setTimeout(resolve, 100));
${body}
`,
    );
    const out = openSync(log, 'w');
    const { status, signal } = spawnSync(process.execPath, [script], { input, stdio: ['pipe', out, out], timeout: 20_000 });
    closeSync(out);
    return { status, signal, output: readFileSync(log, 'utf8') };
  }

  const restored = (output: string) => {
    assert.ok(output.includes(ENTER_SCREEN), 'entered the alternate screen');
    assert.ok(output.lastIndexOf(LEAVE_SCREEN) > output.lastIndexOf(ENTER_SCREEN), 'left it');
  };

  const keptAfter = (output: string, text: string) =>
    assert.ok(output.lastIndexOf(text) > output.lastIndexOf(LEAVE_SCREEN), `${text} kept after leaving`);

  for (const [name, body, status, input] of [
    ['close', 'await tui.close();', 0],
    ['exit', 'process.exit(3);', 3],
    ['throw', "setTimeout(() => { throw new Error('boom'); }, 0);", 1],
    ['ctrlc', 'setTimeout(() => process.exit(9), 5000);', 130, '\u0003'],
  ] as const) {
    it(`prints the log once on the previous screen (${name})`, () => {
      const logged = "console.log('result-%s', 'marker'); console.warn('warn-marker');";
      const result = run(`log-${name}`, body, input, logged);
      assert.equal(result.status, status);
      keptAfter(result.output, 'result-marker');
      keptAfter(result.output, 'warn-marker');
      const after = result.output.slice(result.output.lastIndexOf(LEAVE_SCREEN));
      assert.equal(after.split('result-marker').length, 2);
    });
  }

  it('reports a render error on the previous screen and fails', () => {
    const { status, output } = run(
      'render',
      "void tui.select('Pick', [{ value: 1, get label() { throw new Error('render-failure'); } }]);",
    );
    assert.equal(status, 1);
    keptAfter(output, 'render-failure');
  });

  it('restores the screen on closing', () => {
    const { status, output } = run('close', 'await tui.close();');
    assert.equal(status, 0);
    restored(output);
  });

  it('restores the screen on process.exit', () => {
    const { status, output } = run('exit', 'process.exit(3);');
    assert.equal(status, 3);
    restored(output);
  });

  it('restores the screen on Ctrl+C', () => {
    const { status, output } = run('ctrlc', 'setTimeout(() => process.exit(9), 5000);', '\u0003');
    assert.equal(status, 130);
    restored(output);
  });

  it('restores the screen on SIGTERM', { skip: process.platform === 'win32' }, () => {
    const { signal, output } = run('term', "process.kill(process.pid, 'SIGTERM'); setTimeout(() => {}, 5000);");
    assert.equal(signal, 'SIGTERM');
    restored(output);
  });

  for (const [name, body] of [
    ['throw', "setTimeout(() => { throw new Error('boom-marker'); }, 0);"],
    ['reject', "void Promise.reject(new Error('boom-marker'));"],
  ] as const) {
    it(`restores the screen before printing an uncaught error (${name})`, () => {
      const { status, output } = run(name, body);
      assert.equal(status, 1);
      restored(output);
      assert.ok(output.lastIndexOf('boom-marker') > output.lastIndexOf(LEAVE_SCREEN), 'error stays visible');
    });
  }
});

describe('full screen at a fake terminal', () => {
  function terminal(rows: number) {
    let written = '';
    const stdout = Object.assign(new EventEmitter(), {
      isTTY: true,
      columns: 60,
      rows,
      write(chunk: string, done?: () => void) {
        written += chunk;
        done?.();
        return true;
      },
    });
    const stdin = Object.assign(new PassThrough(), {
      isTTY: true,
      setRawMode: () => stdin,
      ref: () => stdin,
      unref: () => stdin,
    });
    return {
      stdout: stdout as unknown as NodeJS.WriteStream,
      stdin: stdin as unknown as NodeJS.ReadStream,
      resize(next: number) {
        written = '';
        stdout.rows = next;
        stdout.emit('resize');
      },
      output: () => written,
      clear: () => (written = ''),
    };
  }
  const choices = Array.from({ length: 30 }, (_, i) => ({ value: i, label: `Choice-${i + 1}.` }));

  it('windows a long list and follows a resize', async () => {
    const term = terminal(10);
    const tui = createTui({ fullScreen: true, stdin: term.stdin, stdout: term.stdout });
    void tui.select('Pick', choices);
    await tick();
    assert.match(term.output(), /more/);
    assert.doesNotMatch(term.output(), /Choice-30\./);
    term.resize(50);
    await tick();
    assert.match(term.output(), /Choice-30\./);
    await tui.close();
  });

  it('never writes a masked value', async () => {
    const term = terminal(24);
    const tui = createTui({ fullScreen: true, stdin: term.stdin, stdout: term.stdout });
    const answer = tui.input('Password', { mask: true });
    await tick();
    (term.stdin as unknown as PassThrough).write('hunter2-secret');
    await tick();
    (term.stdin as unknown as PassThrough).write('\r');
    assert.equal(await answer, 'hunter2-secret');
    await tick();
    assert.doesNotMatch(term.output(), /hunter2|secret/);
    assert.match(term.output(), /••••/);
    await tui.close();
  });

  // A wrapped address copies with line breaks in it, so it has to stay a link.
  it('keeps a long sign-in address one link on every row it wraps to', async () => {
    const term = terminal(20);
    const tui = createTui({ fullScreen: true, stdin: term.stdin, stdout: term.stdout });
    const url = `https://pds.example/oauth/authorize?request_uri=${'abcdefghij'.repeat(25)}&end`;
    setTui(tui);
    try {
      await browserSignIn(
        {
          storePath: '/dev/null',
          login: async (_handle, options) => {
            term.clear();
            options?.onAuthUrl?.(url);
            await tick();
            const links = [...term.output().matchAll(/\u001b\]8;;([^\u0007\u001b]+)(?:\u0007|\u001b\\)(.*?)\u001b\]8;;(?:\u0007|\u001b\\)/g)];
            assert.ok(links.length > 1, 'wrapped over several rows');
            assert.ok(links.every((link) => link[1] === url), 'every row links to the whole address');
            return { did: 'did:plc:a', client: null };
          },
          restore: async () => null,
          listAccounts: async () => [],
          logout: async () => null,
        },
        'a.example',
      );
    } finally {
      setTui(null);
      await tui.close();
    }
  });

  it('shows the log under the title and scrolls it', async () => {
    const term = terminal(12);
    const tui = createTui({ fullScreen: true, title: 'Heading', stdin: term.stdin, stdout: term.stdout });
    const answer = tui.confirm('Go on?');
    for (let i = 1; i <= 40; i++) console.log(`entry-${i}.`);
    await tick();
    assert.match(term.output(), /Heading/);
    assert.match(term.output(), /entry-40\./);
    assert.match(term.output(), /earlier \(PgUp\)/);
    for (let i = 0; i < 8; i++) {
      (term.stdin as unknown as PassThrough).write('\u001b[5~');
      await tick();
    }
    assert.match(term.output(), /entry-1\./);
    assert.match(term.output(), /newer \(PgDn\)/);
    term.clear();
    console.log('entry-41.');
    await tick();
    assert.doesNotMatch(term.output(), /entry-41\./);
    for (let i = 0; i < 10; i++) {
      (term.stdin as unknown as PassThrough).write('\u001b[6~');
      await tick();
    }
    assert.match(term.output(), /entry-41\./);
    (term.stdin as unknown as PassThrough).write('y');
    assert.equal(await answer, true);
    await tui.close();
  });

  const PAGE_UP = '\u001b[5~';

  async function scrolledBack() {
    const term = terminal(12);
    const tui = createTui({ fullScreen: true, stdin: term.stdin, stdout: term.stdout });
    void tui.confirm('Go on?');
    for (let i = 1; i <= 40; i++) console.log(`entry-${i}.`);
    await tick();
    const press = async (keys: string) => {
      (term.stdin as unknown as PassThrough).write(keys);
      await tick();
    };
    return { term, tui, press };
  }

  it('follows new lines again once everything fits', async () => {
    const { term, tui, press } = await scrolledBack();
    await press(PAGE_UP);
    term.resize(60);
    await tick();
    term.clear();
    for (let i = 41; i <= 120; i++) console.log(`entry-${i}.`);
    await tick();
    assert.match(term.output(), /entry-120\./);
    await tui.close();
  });

  it('keeps its place while a small screen hides the log', async () => {
    const { term, tui, press } = await scrolledBack();
    await press(PAGE_UP);
    term.resize(3);
    await tick();
    term.resize(12);
    await tick();
    term.clear();
    console.log('entry-41.');
    await tick();
    assert.match(term.output(), /newer \(PgDn\)/);
    assert.doesNotMatch(term.output(), /entry-41\./);
    await tui.close();
  });

  it('moves a page for each of two presses read at once', async () => {
    const newer = async (presses: string[]) => {
      const { term, tui, press } = await scrolledBack();
      for (const keys of presses) await press(keys);
      term.clear();
      console.log('entry-41.');
      await tick();
      const count = /↓ (\d+) newer/.exec(term.output())?.[1];
      await tui.close();
      return count;
    };
    assert.equal(await newer([PAGE_UP + PAGE_UP]), await newer([PAGE_UP, PAGE_UP]));
  });

  it('leaves the log its rows under a progress bar', async (t) => {
    const term = terminal(20);
    const tui = createTui({ fullScreen: true, stdin: term.stdin, stdout: term.stdout });
    t.after(() => tui.close()); // or the progress timer keeps a failed run alive
    for (const n of [1, 2, 3]) console.log(`context-${n}.`);
    tui.progress({ label: 'Importing', done: 1, total: 10 });
    void tui.select('Pick', choices);
    await tick();
    term.resize(14);
    await tick();
    for (const n of [1, 2, 3]) assert.match(term.output(), new RegExp(`context-${n}\\.`));
  });

  it('keeps a long list and the latest log lines on one screen', async () => {
    const term = terminal(16);
    const tui = createTui({ fullScreen: true, stdin: term.stdin, stdout: term.stdout });
    console.log('context-line');
    void tui.select('Pick', choices);
    await tick();
    assert.match(term.output(), /context-line/);
    assert.match(term.output(), /more/);
    await tui.close();
  });

  it('keeps the answer row of a prompt taller than the screen', async () => {
    const term = terminal(10);
    const tui = createTui({ fullScreen: true, title: 'Heading', stdin: term.stdin, stdout: term.stdout });
    void tui.confirm(Array.from({ length: 20 }, (_, i) => `plan-${i + 1}.`).join('\n'));
    await tick();
    assert.match(term.output(), /plan-20\./);
    assert.match(term.output(), /y \/ n/);
    assert.doesNotMatch(term.output(), /plan-1\./);
    await tui.close();
  });

  it('gives the console back after a render error', async () => {
    const original = console.log;
    const term = terminal(12);
    const tui = createTui({ fullScreen: true, stdin: term.stdin, stdout: term.stdout });
    const broken = {
      value: 1,
      get label(): string {
        throw new Error('render-failure');
      },
    };
    void tui.select('Pick', [broken]);
    await tick();
    assert.equal(console.log, original);
    await tui.close().catch(() => {});
    process.exitCode = 0; // set by the failure above
  });

  it('gives the console back on closing', async () => {
    const original = console.log;
    const term = terminal(12);
    const tui = createTui({ fullScreen: true, stdin: term.stdin, stdout: term.stdout });
    assert.notEqual(console.log, original);
    await tui.close();
    assert.equal(console.log, original);
  });

  it('leaves the inline interface off the alternate screen', async () => {
    const term = terminal(24);
    const tui = createTui({ stdin: term.stdin, stdout: term.stdout });
    tui.status('working');
    await tick();
    assert.ok(!term.output().includes(ENTER_SCREEN));
    await tui.close();
  });
});
