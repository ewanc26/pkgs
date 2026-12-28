import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderHelp, runCli, takeTuiCommand, type CliSpec } from '../cli.js';
import { screenOptions, setScreen } from '../session.js';

const spec: CliSpec = { name: 'demo', summary: 'Does a demo thing', usage: ['[options]'], options: [], tui: 'Demo' };
const strip = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '');

describe('the tui command', () => {
  afterEach(() => setScreen({}));

  it('is taken from the front, with the -- that pnpm passes on', () => {
    assert.deepEqual(takeTuiCommand(['tui', '-v']), { fullScreen: true, argv: ['-v'] });
    assert.deepEqual(takeTuiCommand(['--', 'tui']), { fullScreen: true, argv: [] });
    assert.deepEqual(takeTuiCommand(['-i', 'tui']), { fullScreen: false, argv: ['-i', 'tui'] });
  });

  async function screenFor(cli: CliSpec, argv: string[]) {
    let seen: unknown;
    let values: unknown;
    await runCli(cli, async (parsed) => {
      seen = screenOptions();
      values = parsed.values;
    }, argv);
    return { seen, values };
  }

  it('asks the interface for the full screen, and only when typed', async () => {
    assert.deepEqual(await screenFor(spec, ['tui', '-v']), { seen: { fullScreen: true, title: 'Demo' }, values: { verbose: true } });
    assert.deepEqual((await screenFor(spec, ['-v'])).seen, {});
  });

  it('is a stray argument for a tool that does not offer it', async (t) => {
    t.mock.method(console, 'error', () => {});
    const { seen } = await screenFor({ ...spec, tui: undefined }, ['tui']);
    assert.equal(seen, undefined);
    assert.equal(process.exitCode, 2);
    process.exitCode = 0;
  });

  it('lets a tool describe its own full screen', () => {
    const help = strip(renderHelp({ ...spec, tuiNote: 'demo tui only asks there.' }));
    assert.match(help, /only asks there/);
    assert.doesNotMatch(help, /whole screen/);
  });

  it('is listed in the help of a tool that offers it', () => {
    const help = strip(renderHelp(spec));
    assert.match(help, /demo tui \[options\]/);
    assert.match(help, /whole screen/);
    assert.doesNotMatch(strip(renderHelp({ ...spec, tui: undefined })), /tui \[options\]|whole screen/);
  });
});
