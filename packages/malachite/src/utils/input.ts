/**
 * Malachite's questions, asked through the prompts every croft.click CLI
 * shares (`@ewanc26/tui/prompt`), plus checks for the export files it reads.
 */
import * as fs from 'fs';
import * as path from 'path';
import { cleanPathInput } from '@ewanc26/tui';
import { confirm as askYesNo, input, inputPath, select } from '@ewanc26/tui/prompt';

export { isNonInteractive } from '@ewanc26/tui/prompt';

/**
 * Validate if a file or directory exists
 */
export function fileExists(filepath: string): boolean {
  try {
    return fs.existsSync(filepath);
  } catch {
    return false;
  }
}

/**
 * Check if path is a directory
 */
export function isDirectory(filepath: string): boolean {
  try {
    return fs.statSync(filepath).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Validate file path and provide helpful feedback
 */
export function validateFilePath(
  filepath: string,
  fileType: 'csv' | 'json' | 'xml' | 'directory' | 'listenbrainz' | 'apple-library'
): { valid: boolean; message?: string } {
  if (!filepath || filepath.trim() === '') {
    return { valid: false, message: '⚠️  Path cannot be empty' };
  }

  const trimmedPath = filepath.trim();
  
  if (!fileExists(trimmedPath)) {
    // Try to provide helpful suggestions
    const dir = path.dirname(trimmedPath);
    const base = path.basename(trimmedPath);
    
    if (!fileExists(dir)) {
      return { valid: false, message: `⚠️  Directory does not exist: ${dir}` };
    }
    
    return { valid: false, message: `⚠️  File not found: ${base}\n   Try checking the file name and path` };
  }

  // Check if it's a directory when we expect a file
  if (fileType !== 'directory' && fileType !== 'listenbrainz' && isDirectory(trimmedPath)) {
    return { valid: false, message: `⚠️  Expected a file but got a directory: ${trimmedPath}` };
  }

  // Check file extension for specific types
  if (fileType === 'csv' && !trimmedPath.toLowerCase().endsWith('.csv')) {
    return { valid: false, message: `⚠️  Expected a CSV file, but got: ${path.extname(trimmedPath)}` };
  }

  if (fileType === 'xml' && !trimmedPath.toLowerCase().endsWith('.xml')) {
    return { valid: false, message: `⚠️  Expected an XML file, but got: ${path.extname(trimmedPath)}` };
  }

  if (fileType === 'json' && !isDirectory(trimmedPath) && !trimmedPath.toLowerCase().endsWith('.json')) {
    return { valid: false, message: `⚠️  Expected a JSON file or directory, but got: ${path.extname(trimmedPath)}` };
  }

  if (fileType === 'apple-library' && !/\.(xml|json|zip)$/i.test(trimmedPath)) {
    return {
      valid: false,
      message: `⚠️  Expected Library.xml or "Apple Music Library Tracks.json" (.json or .json.zip), but got: ${path.extname(trimmedPath)}`,
    };
  }

  // A ListenBrainz export is a .zip of per-month .jsonl files, so accept the
  // archive, the unpacked directory, or any single export file.
  if (fileType === 'listenbrainz' && !isDirectory(trimmedPath)) {
    const lower = trimmedPath.toLowerCase();
    if (!lower.endsWith('.zip') && !lower.endsWith('.json') && !lower.endsWith('.jsonl')) {
      return {
        valid: false,
        message: `⚠️  Expected a .zip, .json, .jsonl, or export directory, but got: ${path.extname(trimmedPath)}`,
      };
    }
  }

  return { valid: true };
}

/**
 * Ask for a file path until it validates. With `optional`, pressing Enter skips
 * and returns an empty string.
 */
export async function promptPath(
  question: string,
  fileType: Parameters<typeof validateFilePath>[1],
  { optional = false, ask }: { optional?: boolean; ask?: (question: string) => Promise<string> } = {}
): Promise<string> {
  const problem = (answer: string) => {
    if (!answer && optional) return null;
    const result = validateFilePath(answer, fileType);
    return result.valid ? null : (result.message ?? 'Enter a path that exists').replace(/^⚠️\s+/, '');
  };
  if (!ask) return inputPath(stripAnsi(question).trim(), { validate: problem });
  while (true) {
    const answer = cleanPathInput(await ask(question));
    const message = problem(answer);
    if (!message) return answer;
    console.log(message);
  }
}

const stripAnsi = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '');

function stripQuotes(text: string): string {
  text = text.trim();
  if ((text.startsWith("'") && text.endsWith("'")) || (text.startsWith('"') && text.endsWith('"'))) {
    return text.slice(1, -1);
  }
  return text;
}

/** Choose one of `options`; returns its key, lower-cased. */
export function menu(title: string, options: Array<{ key: string; label: string; description?: string }>): Promise<string> {
  return select(
    title,
    options.map((o) => ({
      value: o.key.toLowerCase(),
      label: o.label,
      hint: o.description,
      number: /^\d+$/.test(o.key) ? Number(o.key) : undefined,
    })),
  );
}

/** Ask yes or no; a typed "(y/N)" hint is dropped, as every prompt shows its own. */
export function confirm(question: string, defaultYes = false): Promise<boolean> {
  return askYesNo(question.replace(/\s*\([yY]\/[nN]\)\s*$/, ''), defaultYes);
}

/** Ask for a line of text; quotes around a dragged-in path are removed. */
export async function prompt(question: string, hideInput = false): Promise<string> {
  const answer = await input(stripAnsi(question).trim(), { mask: hideInput });
  return hideInput ? answer : stripQuotes(answer);
}
