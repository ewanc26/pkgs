/**
 * Questions for every CLI, answered in the Ink interface when it is running
 * and on plain stdin otherwise. Never blocks when nobody can answer: in
 * non-interactive mode a question is an error that names the flag to pass.
 */
import readline from 'node:readline';
import chalk from 'chalk';
import { cleanPathInput } from './path.js';
import { getTui } from './session.js';
import { whileBlocked } from './status.js';
import type { SelectOption } from './store.js';

let programName = 'this tool';

/** The command name used in messages, e.g. "malachite". */
export function setProgramName(name: string): void {
  programName = name;
}

/**
 * Whether nobody can answer a question: `--non-interactive`, a CI
 * environment, or stdin that isn't a terminal.
 */
export function isNonInteractive(
  argv: readonly string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env,
  stdin: { isTTY?: boolean } = process.stdin,
): boolean {
  return argv.includes('--non-interactive') || Boolean(env.CI) || !stdin.isTTY;
}

/** Thrown when a question is asked with nobody to answer it. */
export class NonInteractiveError extends Error {
  constructor(question: string, hint?: string) {
    super(
      `${programName} needs an answer to "${question.trim()}" but is running non-interactively. ` +
        (hint ?? `Pass the matching flag; see ${programName} --help.`),
    );
    this.name = 'NonInteractiveError';
  }
}

function refuseIfNonInteractive(question: string, hint?: string): void {
  if (!getTui() && isNonInteractive()) throw new NonInteractiveError(question, hint);
}

function readLine(question: string, mask: boolean): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (mask) {
      // Echo a bullet per character instead of the character itself.
      const out = rl as unknown as { _writeToOutput: (text: string) => void; output: NodeJS.WriteStream };
      out._writeToOutput = (text: string) => {
        if (text.includes(question)) out.output.write(text);
        else if (text === '\r\n' || text === '\n') out.output.write(text);
        else out.output.write('•'.repeat(text.length));
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

export interface InputOptions {
  /** Hide what is typed. */
  mask?: boolean;
  /** Return a message to ask again, or nothing to accept. */
  validate?: (value: string) => string | null | undefined;
  /** What to pass instead, named when refusing in non-interactive mode. */
  flag?: string;
}

/** Ask for a line of text. */
export async function input(message: string, options: InputOptions = {}): Promise<string> {
  const flagHint = options.flag ? `Pass ${options.flag}.` : undefined;
  refuseIfNonInteractive(message, flagHint);
  return whileBlocked(options.mask ? 'auth' : 'question', message, () => ask(message, options));
}

async function ask(message: string, options: InputOptions): Promise<string> {
  const tui = getTui();
  if (tui) return tui.input(message, options);
  for (;;) {
    const answer = await readLine(`${chalk.bold('?')} ${message} `, options.mask ?? false);
    const problem = options.validate?.(answer);
    if (!problem) return answer;
    console.log(chalk.red(`  ${problem}`));
  }
}

/** Ask for a file or folder path; a dragged-in path loses its quotes and escapes. */
export async function inputPath(
  message: string,
  options: Omit<InputOptions, 'mask'> = {},
): Promise<string> {
  const validate = options.validate;
  return cleanPathInput(
    await input(message, { ...options, validate: validate && ((value) => validate(cleanPathInput(value))) }),
  );
}

/** Ask yes or no. Defaults to No unless told otherwise. */
export async function confirm(message: string, defaultYes = false, flag?: string): Promise<boolean> {
  refuseIfNonInteractive(message, flag ? `Pass ${flag}.` : undefined);
  return whileBlocked('permission', message, () => askYesNo(message, defaultYes));
}

async function askYesNo(message: string, defaultYes: boolean): Promise<boolean> {
  const tui = getTui();
  if (tui) return tui.confirm(message, defaultYes);
  const answer = (await readLine(`${chalk.bold('?')} ${message} ${defaultYes ? '(Y/n)' : '(y/N)'} `, false))
    .trim()
    .toLowerCase();
  if (answer === 'y' || answer === 'yes') return true;
  if (answer === 'n' || answer === 'no') return false;
  return defaultYes;
}

/** Ask to choose one option. Plain mode shows a numbered list. */
export async function select<T>(
  message: string,
  options: SelectOption<T>[],
  { initial = 0, flag }: { initial?: number; flag?: string } = {},
): Promise<T> {
  refuseIfNonInteractive(message, flag ? `Pass ${flag}.` : undefined);
  return whileBlocked('question', message, () => choose(message, options, initial));
}

async function choose<T>(message: string, options: SelectOption<T>[], initial: number): Promise<T> {
  const tui = getTui();
  if (tui) return tui.select(message, options, initial);

  const numbers = options.map((option, i) => option.number ?? i + 1);
  console.log(`${chalk.bold('?')} ${message}`);
  let group: string | undefined;
  options.forEach((option, i) => {
    if (option.group && option.group !== group) {
      group = option.group;
      console.log(chalk.dim(`  ${group}`));
    }
    const hint = option.hint ? chalk.dim(` — ${option.hint}`) : '';
    console.log(`  ${chalk.cyan(String(numbers[i]).padStart(2))}. ${option.label}${hint}`);
  });
  const range = `${Math.min(...numbers)}-${Math.max(...numbers)}`;
  for (;;) {
    const answer = (await readLine(`  Choose ${range} [${numbers[initial]}]: `, false)).trim();
    if (!answer) return options[initial]!.value;
    const index = numbers.indexOf(Number(answer));
    if (index >= 0) return options[index]!.value;
    console.log(chalk.red(`  Enter one of the numbers shown (${range}).`));
  }
}

export type Outcome = 'preview' | 'file' | 'publish';

/**
 * The question every tool asks before writing: preview, save the converted
 * records as a file, or publish them to `target` (e.g. "Bluesky").
 */
export function chooseOutcome(target: string, { file = true }: { file?: boolean } = {}): Promise<Outcome> {
  return select<Outcome>('What should happen next?', [
    { value: 'preview', label: 'Preview', hint: 'See what would be written; nothing is sent' },
    ...(file ? [{ value: 'file' as const, label: 'Save as a JSON file', hint: 'No sign-in needed' }] : []),
    { value: 'publish', label: `Publish to ${target}`, hint: 'Asks again before writing' },
  ]);
}
