import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LogBuffer } from '../log/buffer.js';
import { logWindow, moveRow } from '../log/window.js';

const lines = (...texts: string[]) => texts.map((text) => ({ stream: 'stdout' as const, text }));

describe('LogBuffer', () => {
  it('splits writes, keeps colour and drops cursor movement', () => {
    const log = new LogBuffer();
    log.add('stdout', '\u001b[32mone\u001b[39m\n\ttwo\n');
    log.add('stderr', 'old\r\u001b[2Knew\r\n');
    assert.deepEqual(
      log.lines.map((line) => line.text),
      ['\u001b[32mone\u001b[39m', '\ttwo', 'new'],
    );
  });

  it('strips resets and line deletion, and keeps text before a trailing colour code', () => {
    const log = new LogBuffer();
    log.add('stdout', '\u001bca\u001b[1Mb\u001b(Bc\u001b]8;;u\u001b\\d\n');
    log.add('stdout', 'done\r\u001b[0m\n');
    assert.deepEqual(
      log.lines.map((line) => line.text),
      ['abc\u001b]8;;u\u001b\\d', 'done\u001b[0m'],
    );
  });

  it('keeps a reset from a part of a line that a carriage return hid', () => {
    const log = new LogBuffer();
    log.add('stdout', '\u001b[31ma\nb\n\u001b[0m\n');
    log.add('stdout', '\u001b[31mold\rnew\r\u001b[0m\n');
    assert.deepEqual(
      log.lines.map((line) => line.text),
      ['\u001b[31ma', 'b', '\u001b[0m', '\u001b[31mnew\u001b[0m'],
    );
  });

  it('drops whole terminal commands but keeps links', () => {
    const log = new LogBuffer();
    log.add('stdout', 'a\u001b]52;c;Zm9v\u0007b\u001b]0;title\u001b\\c\u001bPpayload\u001b\\d\u001b_apc\u001b\\e\n');
    log.add('stdout', '\u001b]8;;http://x\u0007link\u001b]8;;\u0007\n');
    assert.deepEqual(
      log.lines.map((line) => line.text),
      ['abcde', '\u001b]8;;http://x\u0007link\u001b]8;;\u0007'],
    );
  });

  it('disarms a terminal command that is never ended', () => {
    const log = new LogBuffer();
    log.add('stdout', 'a\u001b]52;c;Zm9v\nb\u001b]8;;http://x\n');
    assert.deepEqual(
      log.lines.map((line) => line.text),
      ['a52;c;Zm9v', 'b8;;http://x'],
    );
  });

  it('keeps only the newest lines and says how many went', () => {
    const log = new LogBuffer(2);
    for (const n of [1, 2, 3]) log.add('stdout', `${n}\n`);
    assert.equal(log.dropped, 1);
    let written = '';
    const stream = { write: (text: string) => (written += text) } as unknown as NodeJS.WriteStream;
    log.replay(stream, stream);
    assert.equal(written, '(1 earlier lines were not kept)\n2\n3\n');
  });
});

describe('logWindow', () => {
  const at = (line: number, row = 0) => ({ line, row });

  it('ends at the given row', () => {
    const view = logWindow(lines('a', 'b', 'c', 'd'), at(2), 2, 10);
    assert.deepEqual(view.rows, ['b', 'c']);
    assert.deepEqual([view.above, view.below], [1, 1]);
  });

  it('wraps long and double-width lines to the width', () => {
    assert.deepEqual(logWindow(lines('abcdef', '漢字漢'), null, 4, 4).rows, ['abcd', 'ef', '漢字', '漢']);
  });

  it('can show every row of a line taller than the window', () => {
    const tall = lines('abcdefgh');
    const newest = logWindow(tall, null, 2, 3);
    assert.deepEqual([newest.rows, newest.above], [['def', 'gh'], 1]);
    assert.deepEqual(logWindow(tall, moveRow(tall, newest.first, 0, 3), 2, 3).rows, ['abc', 'def']);
  });

  it('fills from later rows at the top', () => {
    assert.deepEqual(logWindow(lines('a', 'b', 'c'), at(0), 2, 10).rows, ['a', 'b']);
  });

  it('stays on the same line when a wider terminal wraps it to fewer rows', () => {
    const view = logWindow(lines('abcdefghi', 'j', 'k'), at(0, 2), 1, 20);
    assert.deepEqual(view.rows, ['abcdefghi']);
  });

  it('passes over no row when paging between short and long lines', () => {
    const mixed = lines('a', 'b', 'c', 'd', 'eeeeeeeee', 'fffffffff', 'g');
    const seen = new Set<string>();
    let view = logWindow(mixed, at(0), 4, 3);
    for (let i = 0; i < 10; i++) {
      for (let line = view.first.line, row = view.first.row, n = 0; n < view.rows.length; n++) {
        seen.add(`${line}:${row}`);
        ({ line, row } = moveRow(mixed, { line, row }, 1, 3));
      }
      view = logWindow(mixed, moveRow(mixed, view.last, 3, 3), 4, 3);
    }
    assert.equal(seen.size, 11);
  });
});

describe('logged text cannot command the terminal', () => {
  const hostile = [
    '\x1b]5\x1b]0;x\x072;c;aGk=\x07',
    '\x1b\x1b[2J]52;c;aGk=\x07',
    '\x1b\x00]52;c;aGk=\x07',
    '\x9d52;c;aGk=\x9c',
    '\x9b2J',
    '\x1b]52;c;aGk=',
    '\x1b]8;;http://a\x9d52;c;aGk=\x07',
    'a\x7fb\x1b',
  ];

  it('leaves only colour codes and links', () => {
    for (const input of hostile) {
      const buffer = new LogBuffer();
      buffer.add('stdout', `${input}\n`);
      const rest = buffer.lines[0]!.text.replace(/\x1b\[[0-9;:]*m|\x1b\]8;[^\x00-\x1f\x7f-\x9f]*(?:\x07|\x1b\\)/g, '');
      assert.doesNotMatch(rest, /[\x00-\x08\x0a-\x1f\x7f-\x9f]/, JSON.stringify(input));
    }
  });

  it('keeps colour, links and tabs', () => {
    const line = '\x1b[31mred\x1b[0m\t\x1b]8;;https://example.com/é\x1b\\link\x1b]8;;\x07';
    const buffer = new LogBuffer();
    buffer.add('stdout', `${line}\n`);
    assert.equal(buffer.lines[0]!.text, line);
  });
});
