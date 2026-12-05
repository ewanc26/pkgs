import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Tui } from '@ewanc26/tui';
import { setTui } from '@ewanc26/tui/session';
import { checkInputFile, runWizard } from '../wizard.js';

const dir = mkdtempSync(join(tmpdir(), 'opal-'));
const file = join(dir, 'out box.json');
writeFileSync(file, '[]');

/** An interface that answers questions from a script and records how they were asked. */
function scripted(answers: string[]) {
  const asked: { message: string; mask?: boolean }[] = [];
  const tui = {
    select: async (message: string) => (asked.push({ message }), answers.shift()),
    input: async (message: string, options?: { mask?: boolean }) => {
      asked.push({ message, mask: options?.mask });
      return answers.shift();
    },
  } as unknown as Tui;
  setTui(tui);
  return { tui, asked };
}

describe('opal wizard', () => {
  it('rejects missing files and folders, and accepts a dragged-in path', () => {
    assert.match(checkInputFile('')!, /Enter the path/);
    assert.match(checkInputFile(join(dir, 'nope'))!, /No such file/);
    assert.match(checkInputFile(dir)!, /folder/);
    assert.equal(checkInputFile(`'${file}' `), null);
  });

  it('previews without asking for a file to save', async () => {
    const { asked } = scripted(['mastodon', `'${file}'`, 'preview']);
    assert.deepEqual(await runWizard(), {
      source: 'mastodon', input: file, output: undefined, publish: true, preview: true,
    });
    assert.equal(asked.length, 3);
    setTui(null);
  });
});
