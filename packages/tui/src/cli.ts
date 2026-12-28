/**
 * One command-line shape for every tool: the same general and sign-in flags,
 * spelled the same way, the same `--help` layout, and the same handling of
 * usage errors, `--version`, log levels and failures. A tool declares only
 * what it offers.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import chalk from 'chalk';
import { levelFromFlags, log, Logger, setGlobalLogger } from './log.js';
import { NonInteractiveError, setProgramName } from './prompt.js';
import { setScreen, stopTui } from './session.js';
import { reportFailure, startStatus } from './status.js';

/** One thing a tool offers (a source, mode or target), shown in menus, help and web pages. */
export interface Offering<T extends string = string> {
  value: T;
  label: string;
  hint: string;
}

export interface OptionSpec {
  /** Long name, as typed after `--`. */
  name: string;
  short?: string;
  type: 'string' | 'boolean';
  /** Placeholder for a string's value in help, e.g. `path`. */
  value?: string;
  description: string;
  /** Help section; "Options" by default. */
  group?: string;
  multiple?: boolean;
  /** Old spellings still accepted, each with a one-line notice. */
  aliases?: string[];
  /** Accepted, but left out of `--help`. */
  hidden?: boolean;
  /** No longer supported: using it fails with this message. */
  removed?: string;
}

export interface CliSpec {
  /** The command, e.g. "malachite". */
  name: string;
  /** One line saying what it does. */
  summary: string;
  version?: string;
  /** Usage lines, each without the command name, e.g. "-i <path> [options]". */
  usage: string[];
  /** What the tool offers; the general flags are added for every tool. */
  options: OptionSpec[];
  /** Add the sign-in flags (--handle, --login, --logout, --accounts). */
  signIn?: boolean;
  allowPositionals?: boolean;
  /** Offer `<name> tui`, the same tool on the full screen under this heading. */
  tui?: string;
  /** What the help says `<name> tui` does, where the usual description does not fit. */
  tuiNote?: string;
  examples?: Array<{ note?: string; command: string }>;
  /** Paragraphs after the examples. */
  notes?: string[];
}

/** Flags several tools take, spelled once. Pass a description to say what the tool does with it. */
export const standardOptions = {
  input: (description: string, value = 'path'): OptionSpec => ({ name: 'input', short: 'i', type: 'string', value, description }),
  output: (description: string, value = 'path'): OptionSpec => ({ name: 'output', short: 'o', type: 'string', value, description }),
  dryRun: (description = 'Show what would happen without writing anything'): OptionSpec => ({ name: 'dry-run', type: 'boolean', description }),
  yes: (description = 'Skip confirmation prompts'): OptionSpec => ({ name: 'yes', short: 'y', type: 'boolean', description }),
};

const GENERAL = 'General';
const SIGN_IN = 'Sign-in';

const generalOptions: OptionSpec[] = [
  { name: 'verbose', short: 'v', type: 'boolean', description: 'Show debug output', group: GENERAL },
  { name: 'quiet', short: 'q', type: 'boolean', description: 'Show only warnings and errors', group: GENERAL },
  { name: 'non-interactive', type: 'boolean', description: 'Never ask questions; fail if something is missing (automatic in CI and without a terminal)', group: GENERAL },
  { name: 'no-tui', type: 'boolean', description: 'Plain text output instead of the terminal interface', group: GENERAL },
  { name: 'help', short: 'h', type: 'boolean', description: 'Show this help', group: GENERAL },
  { name: 'version', type: 'boolean', description: 'Print the version', group: GENERAL },
];

const signInOptions: OptionSpec[] = [
  { name: 'handle', type: 'string', value: 'handle', description: 'Account to use or sign in as. Only needed the first time, or when several accounts are signed in', group: SIGN_IN, aliases: ['identifier'] },
  { name: 'login', type: 'boolean', description: 'Sign in through your browser (with --handle), then exit', group: SIGN_IN, aliases: ['oauth-login'] },
  { name: 'logout', type: 'boolean', description: 'Forget a saved sign-in (choose one with --handle)', group: SIGN_IN },
  { name: 'accounts', type: 'boolean', description: 'List signed-in accounts', group: SIGN_IN, aliases: ['list-sessions'] },
  {
    name: 'password', short: 'p', type: 'string', group: SIGN_IN, hidden: true, description: '',
    removed: 'App passwords are no longer supported. Sign in through your browser once with --login --handle <your.handle>; later runs reuse it.',
  },
];

export const SUPPORT_LINKS = [
  'Ko-fi: https://ko-fi.com/ewancroft',
  'GitHub Sponsors: https://github.com/sponsors/ewanc26',
  'Liberapay: https://liberapay.com/ewanc26/',
];

/** Every option a spec accepts, general and sign-in flags included. */
export function allOptions(spec: CliSpec): OptionSpec[] {
  const own = new Set(spec.options.map((o) => o.name));
  const extra = [...(spec.signIn ? signInOptions : []), ...generalOptions].filter((o) => !own.has(o.name));
  const all = [...spec.options, ...extra];
  const shorts = new Set<string>();
  for (const option of all) {
    if (!option.short) continue;
    if (shorts.has(option.short)) throw new Error(`${spec.name}: -${option.short} is used by more than one option`);
    shorts.add(option.short);
  }
  return all;
}

/**
 * The version in the nearest package.json above a module, for `--version`.
 * Pass `import.meta.url` from the CLI's entry point.
 */
export function packageVersion(moduleUrl: string): string | undefined {
  let dir = path.dirname(fileURLToPath(moduleUrl));
  for (;;) {
    try {
      return (JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8')) as { version?: string }).version;
    } catch {
      const parent = path.dirname(dir);
      if (parent === dir) return undefined;
      dir = parent;
    }
  }
}

/** A command line that can't be used, e.g. an unknown flag. */
export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

export type CliValues = Record<string, string | boolean | string[] | undefined>;

export interface ParsedCli {
  values: CliValues;
  positionals: string[];
  /** Notices for old spellings that were used. */
  notices: string[];
}

/** Parse a command line against a spec. Throws {@link CliUsageError}. */
export function parseCli(spec: CliSpec, argv: string[]): ParsedCli {
  // pnpm forwards a literal "--" when a script is run as `pnpm <tool> -- --flag`.
  // Left in place it ends option parsing, so the flags after it become positionals.
  if (argv[0] === '--') argv = argv.slice(1);
  const options = allOptions(spec);
  const config: Record<string, { type: 'string' | 'boolean'; short?: string; multiple?: boolean }> = {};
  const canonical = new Map<string, OptionSpec>();
  for (const option of options) {
    config[option.name] = { type: option.type, ...(option.short && { short: option.short }), ...(option.multiple && { multiple: true }) };
    canonical.set(option.name, option);
    for (const alias of option.aliases ?? []) {
      config[alias] = { type: option.type, ...(option.multiple && { multiple: true }) };
      canonical.set(alias, option);
    }
  }

  let parsed: { values: CliValues; positionals: string[] };
  try {
    parsed = parseArgs({ args: argv, options: config, allowPositionals: spec.allowPositionals ?? false, strict: true }) as typeof parsed;
  } catch (error) {
    throw new CliUsageError((error as Error).message.replace(/\. To specify a positional.*$/s, '.'));
  }

  const values: CliValues = {};
  const notices: string[] = [];
  for (const [key, value] of Object.entries(parsed.values)) {
    const option = canonical.get(key)!;
    if (option.removed) throw new CliUsageError(option.removed);
    if (key !== option.name) notices.push(`--${key} is now --${option.name}.`);
    values[option.name] = value;
  }
  return { values, positionals: parsed.positionals, notices };
}

/** Split off a leading `tui`, which asks for the full screen. */
export function takeTuiCommand(argv: string[]): { fullScreen: boolean; argv: string[] } {
  const rest = argv[0] === '--' ? argv.slice(1) : argv; // pnpm passes one on
  return rest[0] === 'tui' ? { fullScreen: true, argv: rest.slice(1) } : { fullScreen: false, argv };
}

function wrap(text: string, width: number, indent: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.map((l, i) => (i === 0 ? l : ' '.repeat(indent) + l));
}

function label(option: OptionSpec): string {
  const long = `--${option.name}${option.type === 'string' ? ` <${option.value ?? 'value'}>` : ''}`;
  return option.short ? `-${option.short}, ${long}` : `    ${long}`;
}

/** The `--help` text: usage, the tool's options by group, sign-in, general, examples, notes, support. */
export function renderHelp(spec: CliSpec, columns = 80): string {
  const heading = (text: string) => chalk.bold(text);
  const out: string[] = [`${chalk.bold(spec.name)} — ${spec.summary}`, '', heading('Usage:')];
  for (const usage of spec.usage) out.push(`  ${spec.name} ${usage}`);
  if (spec.tui) out.push(`  ${spec.name} tui [options]`);

  const shown = allOptions(spec).filter((o) => !o.hidden && !o.removed);
  const width = Math.min(34, Math.max(...shown.map((o) => label(o).length)) + 2);
  const groups = new Map<string, OptionSpec[]>();
  for (const option of shown) {
    const group = option.group ?? 'Options';
    groups.set(group, [...(groups.get(group) ?? []), option]);
  }
  // The tool's own groups first, in the order declared, then sign-in, then general.
  const order = [...groups.keys()].sort((a, b) => rank(a) - rank(b));
  function rank(group: string) {
    return group === GENERAL ? 2 : group === SIGN_IN ? 1 : 0;
  }
  for (const group of order) {
    out.push('', heading(`${group}:`));
    for (const option of groups.get(group)!) {
      const name = label(option);
      const pad = name.length + 2 > width ? `\n${' '.repeat(width + 2)}` : ' '.repeat(width - name.length);
      out.push(`  ${name}${pad}${wrap(option.description, columns - width - 2, width + 2).join('\n')}`);
    }
  }

  if (spec.examples?.length) {
    out.push('', heading('Examples:'));
    for (const example of spec.examples) {
      if (example.note) out.push(chalk.dim(`  # ${example.note}`));
      out.push(`  ${example.command}`, '');
    }
    out.pop();
  }
  const tuiNote = spec.tuiNote ?? `${spec.name} tui draws on the whole screen: PgUp and PgDn scroll what has been printed, and the last 10,000 lines are printed to the terminal on closing. Where ${spec.name} would use plain text, so does ${spec.name} tui.`;
  for (const note of [...(spec.notes ?? []), ...(spec.tui ? [tuiNote] : [])]) out.push('', wrap(note, columns, 0).join('\n'));
  out.push('', heading('Support:'), ...SUPPORT_LINKS.map((l) => `  ${l}`));
  return out.join('\n');
}

function reportUsageError(name: string, error: CliUsageError): void {
  console.error(chalk.red(`${name}: ${error.message}`));
  console.error(`Run ${name} --help to see the options.`);
  process.exitCode = 2;
}

/**
 * Run a CLI: parse against its spec, answer --help and --version, set the log
 * level, run `main`, and report any failure the same way for every tool.
 * Usage errors exit 2, failures 1.
 */
export async function runCli(
  spec: CliSpec,
  main: (cli: ParsedCli) => Promise<void>,
  argv: string[] = process.argv.slice(2),
): Promise<void> {
  setProgramName(spec.name);
  const command = spec.tui ? takeTuiCommand(argv) : { fullScreen: false, argv };
  setScreen(command.fullScreen ? { fullScreen: true, title: spec.tui } : {});
  let cli: ParsedCli;
  try {
    cli = parseCli(spec, command.argv);
  } catch (error) {
    if (!(error instanceof CliUsageError)) throw error;
    return reportUsageError(spec.name, error);
  }
  if (cli.values.help) return void console.log(renderHelp(spec));
  if (cli.values.version) return void console.log(spec.version ?? 'unknown');

  setGlobalLogger(new Logger(levelFromFlags({ verbose: cli.values.verbose === true, quiet: cli.values.quiet === true })));
  startStatus(spec.name);
  for (const notice of cli.notices) log.warn(notice);

  try {
    await main(cli);
  } catch (error) {
    if (error instanceof CliUsageError) {
      reportUsageError(spec.name, error);
    } else {
      const message = error instanceof NonInteractiveError ? error.message : (error as Error)?.message ?? String(error);
      log.fatal(message);
      reportFailure(message);
      if (cli.values.verbose && error instanceof Error && error.stack) log.debug(error.stack);
      process.exitCode = 1;
    }
  } finally {
    log.closeLogFile();
    await stopTui();
  }
}
