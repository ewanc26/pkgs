/** The questions opal asks at a terminal when run without arguments. */
import { existsSync, statSync } from 'node:fs';
import { cleanPathInput } from '@ewanc26/tui/path';
import { chooseOutcome, inputPath, select } from '@ewanc26/tui/prompt';
import type { Platform } from './types.js';
import { PLATFORMS } from './offerings.js';

export interface WizardAnswers {
  source: Platform;
  input: string;
  output?: string;
  publish: boolean;
  /** Show what would be published, without signing in. */
  preview: boolean;
}

/** Whether a typed or dragged-in answer names a readable file. */
export function checkInputFile(answer: string): string | null {
  const path = cleanPathInput(answer);
  if (!path) return 'Enter the path to your export file';
  if (!existsSync(path)) return `No such file: ${path}`;
  return statSync(path).isFile() ? null : 'That is a folder; choose the export file inside it';
}

/** Ask for everything at the terminal, in the interface or as plain prompts. */
export async function runWizard(): Promise<WizardAnswers> {
  const source = await select('Opal: which export are you converting?', [...PLATFORMS]);
  const input = await inputPath('Path to the export file (you can drag it in):', { validate: checkInputFile });
  const action = await chooseOutcome('Bluesky');
  const output =
    action === 'file'
      ? await inputPath('Save the converted posts to:', {
          validate: (answer) => (answer ? null : 'Enter a file name'),
        })
      : undefined;
  return { source, input, output, publish: action !== 'file', preview: action === 'preview' };
}
