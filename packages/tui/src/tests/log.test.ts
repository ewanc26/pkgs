import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LogBuffer } from '../log-buffer.js';
import { logWindow } from '../log-window.js';

const lines = (...texts: string[]) => texts.map((text) => ({ stream: 'stdout' as const, text }));

describe('LogBuffer', () => {
  it('splits writes, keeps colour and drops cursor movement', () => {
    const log = new LogBuffer();
    log.add('stdout', '\u001b[32mone\u001b[39m\n\ttwo\n');
    log.add('stderr', 'old\r\u001b[2Knew\r\n');
    assert.deepEqual(
      log.lines.map((line) => line.text),
      ['\u001b[32mone\u001b[39m', '    two', 'new'],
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
  it('ends at the given line', () => {
    assert.deepEqual(logWindow(lines('a', 'b', 'c', 'd'), 3, 2, 10), { rows: ['b', 'c'], start: 1, end: 3 });
  });

  it('wraps long and double-width lines to the width', () => {
    assert.deepEqual(logWindow(lines('abcdef', '漢字漢'), 2, 4, 4).rows, ['abcd', 'ef', '漢字', '漢']);
  });

  it('keeps the end of a line taller than the window', () => {
    assert.deepEqual(logWindow(lines('abcdefgh'), 1, 2, 3).rows, ['def', 'gh']);
  });

  it('fills from later lines at the top', () => {
    assert.deepEqual(logWindow(lines('a', 'b', 'c'), 1, 2, 10), { rows: ['a', 'b'], start: 0, end: 2 });
  });
});
