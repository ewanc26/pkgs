import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Tui } from '../index.js';
import { setTui } from '../session.js';
import { startSpinner, succeedSpinner, configureSpinner } from '../spinner.js';

// pnpm -r forces colour, so compare the text without its escape codes.
const strip = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '');

function fakeTui() {
  const statuses: Array<string | null> = [];
  const tui = { status: (text: string | null) => statuses.push(text) } as unknown as Tui;
  return { tui, statuses };
}

describe('spinner inside the terminal interface', () => {
  afterEach(() => {
    setTui(null);
    configureSpinner({ indent: '' });
  });

  it('shows the label as the status line and clears it on success', () => {
    const { tui, statuses } = fakeTui();
    setTui(tui);
    const lines: string[] = [];
    const log = console.log;
    console.log = (...args: unknown[]) => lines.push(strip(args.join(' ')));
    try {
      startSpinner('Working');
      succeedSpinner('Done');
    } finally {
      console.log = log;
    }
    assert.deepEqual(statuses, ['Working', null]);
    assert.deepEqual(lines, ['✔ Done']);
  });

  it('indents the outcome line when configured', () => {
    const { tui } = fakeTui();
    setTui(tui);
    configureSpinner({ indent: '  ' });
    const lines: string[] = [];
    const log = console.log;
    console.log = (...args: unknown[]) => lines.push(strip(args.join(' ')));
    try {
      startSpinner('Working');
      succeedSpinner('Done');
    } finally {
      console.log = log;
    }
    assert.deepEqual(lines, ['  ✔ Done']);
  });
});
