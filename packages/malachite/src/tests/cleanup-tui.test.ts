/**
 * Cleanup in malachite's terminal menu.
 *
 * The menu is built from the shared offerings, so this checks the part the
 * shared list cannot: choosing Clean up asks whether to preview or rewrite,
 * and never falls through to the import questions (file, direction, Rocksky).
 */

import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert';
import type { Tui } from '@ewanc26/tui';
import { setTui } from '../utils/tui.js';
import { runInteractiveMode } from '../lib/cli.js';

interface ShownPrompt {
  message: string;
  options: { value: unknown; label: string; group?: string }[];
}

/** A stand-in interface that answers each menu in turn and records it. */
function answering(...replies: string[]) {
  const prompts: ShownPrompt[] = [];
  setTui({
    select: async (message: string, options: ShownPrompt['options']) => {
      prompts.push({ message, options });
      return replies.shift()!;
    },
    input: async () => '',
    confirm: async (_message: string, defaultYes?: boolean) => Boolean(defaultYes),
    status: () => {},
    progress: () => {},
    countdown: async () => {},
    close: async () => {},
  } as unknown as Tui);
  return prompts;
}

describe('cleanup in the terminal menu', () => {
  afterEach(() => setTui(null));

  it('offers Clean up and asks whether to preview or rewrite', async () => {
    const prompts = answering('cleanup', 'preview');
    const args = await runInteractiveMode();

    assert.strictEqual(prompts.length, 2);

    const menu = prompts[0]!;
    const cleanup = menu.options.find((option) => option.value === 'cleanup');
    assert.ok(cleanup, 'the menu offers cleanup');
    assert.strictEqual(cleanup.label, 'Clean up');
    assert.strictEqual(cleanup.group, 'Maintenance');

    const outcome = prompts[1]!;
    assert.strictEqual(outcome.message, 'What should happen next?');
    assert.deepStrictEqual(
      outcome.options.map((option) => option.label),
      ['Preview the cleanup', 'Rewrite the records'],
      'cleanup does not ask to publish'
    );
    assert.ok(
      outcome.options.every((option) => !option.label.includes('Teal')),
      'rewriting in place is not described as publishing'
    );

    assert.deepStrictEqual(args, { mode: 'cleanup', 'dry-run': true });
  });

  it('asks nothing else when asked to rewrite', async () => {
    const prompts = answering('cleanup', 'rewrite');
    const args = await runInteractiveMode();

    // No export file, direction, Rocksky or extra confirmation question: the
    // CLI shows the plan and asks once before writing.
    assert.strictEqual(prompts.length, 2);
    assert.deepStrictEqual(args, { mode: 'cleanup', 'dry-run': false });
  });
});
