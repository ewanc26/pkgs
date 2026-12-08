/**
 * Terminal output shared by every CLI: levelled log lines, headings and
 * key/value rows, with an optional plain-text log file.
 *
 * Lines go through `console`, which the Ink interface (when running) prints
 * above its prompt, so the same calls work in both modes.
 */
import fs from 'node:fs';
import path from 'node:path';
import chalk from 'chalk';

export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
  SILENT = 4,
}

/** Colours, and OSC sequences such as links, which a log file has no use for. */
const ANSI = /\x1b\[[0-9;]*m|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

export class Logger {
  private stream: fs.WriteStream | null = null;
  private file: string | null = null;

  constructor(private level: LogLevel = LogLevel.INFO) {}

  setLevel(level: LogLevel): void {
    this.level = level;
  }

  getLevel(): LogLevel {
    return this.level;
  }

  /** Also write every line, without colour, to a timestamped file in `dir`. */
  enableFileLogging(dir: string, name = 'run'): string | null {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
      this.file = path.join(dir, `${name}-${stamp}.log`);
      this.stream = fs.createWriteStream(this.file, { flags: 'a' });
      this.toFile('LOG', `Log started at ${new Date().toISOString()}`);
      return this.file;
    } catch (error) {
      console.error('Could not start the log file:', (error as Error).message);
      return null;
    }
  }

  getLogFile(): string | null {
    return this.file;
  }

  closeLogFile(): void {
    if (!this.stream) return;
    this.toFile('LOG', `Log ended at ${new Date().toISOString()}`);
    this.stream.end();
    this.stream = null;
  }

  private toFile(kind: string, message: string): void {
    this.stream?.write(`[${new Date().toISOString()}] [${kind}] ${message.replace(ANSI, '')}\n`);
  }

  private emit(
    level: LogLevel,
    kind: string,
    line: string,
    message: string,
    stream: 'log' | 'warn' | 'error' = 'log',
    args: unknown[] = [],
  ): void {
    if (level < this.level) return;
    console[stream](line, ...args);
    this.toFile(kind, message);
  }

  debug(message: string, ...args: unknown[]): void {
    this.emit(LogLevel.DEBUG, 'DEBUG', chalk.gray(`[debug] ${message}`), message, 'log', args);
  }
  info(message: string, ...args: unknown[]): void {
    this.emit(LogLevel.INFO, 'INFO', message, message, 'log', args);
  }
  success(message: string, ...args: unknown[]): void {
    this.emit(LogLevel.INFO, 'SUCCESS', chalk.green(`✔ ${message}`), message, 'log', args);
  }
  /** A step under way. */
  progress(message: string, ...args: unknown[]): void {
    this.emit(LogLevel.INFO, 'PROGRESS', chalk.cyan(`→ ${message}`), message, 'log', args);
  }
  warn(message: string, ...args: unknown[]): void {
    this.emit(LogLevel.WARN, 'WARN', chalk.yellow(`⚠ ${message}`), message, 'warn', args);
  }
  error(message: string, ...args: unknown[]): void {
    this.emit(LogLevel.ERROR, 'ERROR', chalk.red(`✖ ${message}`), message, 'error', args);
  }
  /** An error that ends the run. */
  fatal(message: string, ...args: unknown[]): void {
    this.emit(LogLevel.ERROR, 'FATAL', chalk.red.bold(`✖ ${message}`), message, 'error', args);
  }
  /** A heading for a stage of the run. */
  section(title: string): void {
    this.emit(LogLevel.INFO, 'SECTION', `\n${chalk.bold(title)}`, title);
  }
  /** A labelled value under a heading. */
  keyValue(key: string, value: string | number): void {
    this.emit(LogLevel.INFO, 'INFO', `  ${chalk.dim(`${key}:`)} ${value}`, `${key}: ${value}`);
  }
  blank(): void {
    if (this.level < LogLevel.SILENT) console.log('');
  }
  /** Output the user asked for (a list, a plan), shown at every level but silent. */
  raw(message: string, ...args: unknown[]): void {
    this.emit(LogLevel.ERROR, 'OUTPUT', message, message, 'log', args);
  }
}

let current = new Logger();

export function setGlobalLogger(logger: Logger): void {
  current = logger;
}

export function getLogger(): Logger {
  return current;
}

/** The level `--verbose` / `--quiet` ask for. */
export function levelFromFlags(flags: { verbose?: boolean; quiet?: boolean }): LogLevel {
  if (flags.verbose) return LogLevel.DEBUG;
  if (flags.quiet) return LogLevel.WARN;
  return LogLevel.INFO;
}

/** The process-wide logger's methods. */
export const log = {
  debug: (message: string, ...args: unknown[]) => current.debug(message, ...args),
  info: (message: string, ...args: unknown[]) => current.info(message, ...args),
  success: (message: string, ...args: unknown[]) => current.success(message, ...args),
  progress: (message: string, ...args: unknown[]) => current.progress(message, ...args),
  warn: (message: string, ...args: unknown[]) => current.warn(message, ...args),
  error: (message: string, ...args: unknown[]) => current.error(message, ...args),
  fatal: (message: string, ...args: unknown[]) => current.fatal(message, ...args),
  section: (title: string) => current.section(title),
  keyValue: (key: string, value: string | number) => current.keyValue(key, value),
  blank: () => current.blank(),
  raw: (message: string, ...args: unknown[]) => current.raw(message, ...args),
  setLevel: (level: LogLevel) => current.setLevel(level),
  getLevel: () => current.getLevel(),
  enableFileLogging: (dir: string, name?: string) => current.enableFileLogging(dir, name),
  getLogFile: () => current.getLogFile(),
  closeLogFile: () => current.closeLogFile(),
};
