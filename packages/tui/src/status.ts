/**
 * What a CLI is doing, told to the terminal it runs in:
 *
 * - the Program Status Protocol (OSC 7501: working, waiting on the person,
 *   done, failed), https://www.superlogical.com/rex/docs/build/program-status;
 * - the window title (OSC 2), saved on the title stack and restored on exit;
 * - a progress bar in the tab or taskbar (OSC 9;4), only in terminals known to
 *   read it, since older ones take OSC 9 for a notification;
 * - links (OSC 8) in the lines the program prints;
 * - how to start the program again after the terminal restarts (the Program
 *   Resume Protocol, OSC 7577), only where the terminal hands out a token,
 *   https://www.superlogical.com/rex/docs/build/program-resume.
 *
 * Terminals ignore escape sequences they don't know, so elsewhere nothing
 * changes. Nothing is sent in CI, through a pipe or with TERM=dumb, and
 * NO_PROGRAM_STATUS=1 turns all of it off.
 */
import { createHash } from 'node:crypto';
import { writeSync } from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export type BlockedKind = 'permission' | 'question' | 'auth';
type State = 'idle' | 'working' | 'blocked' | 'done' | 'error';

interface Report {
  state: State;
  msg?: string;
  progress?: number;
  kind?: BlockedKind;
}

/** Working reports closer together than this are coalesced into the latest. */
const MIN_INTERVAL_MS = 250;
/** The protocol allows 2048 bytes of decoded text; a status line needs far fewer. */
const MAX_MESSAGE_CHARS = 300;
const MAX_TITLE_CHARS = 80;

let fd: number | null = null;
let app = '';
let current: Report | null = null;
let sentKey = '';
let sentAt = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let outcome: Report | null = null;
let progressBar = false;
let links = false;
let resumeToken: string | null = null;
let resumeReported = false;

/** The Program Resume Protocol's minimum: a longer report may be dropped. */
const MAX_RESUME_REPORT_BYTES = 2048;
const MAX_RESUME_ARGS = 64;

/** Whether status reports would reach a terminal that can show them. */
export function statusTarget(
  env: NodeJS.ProcessEnv = process.env,
  stdout: { isTTY?: boolean } = process.stdout,
  stderr: { isTTY?: boolean } = process.stderr,
): number | null {
  if (env.CI || env.TERM === 'dumb' || isOff(env.NO_PROGRAM_STATUS)) return null;
  if (stdout.isTTY) return 1;
  if (stderr.isTTY) return 2;
  return null;
}

const isOff = (value: string | undefined) => value !== undefined && value !== '' && value !== '0' && value.toLowerCase() !== 'false';

/**
 * Terminals that draw OSC 9;4 as progress. Others, such as older iTerm2 and
 * kitty, show OSC 9 as a notification, so the sequence would spam them.
 */
export function progressBarSupported(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.WT_SESSION || env.ConEmuANSI === 'ON' || env.REX_BLOCK) return true;
  switch (env.TERM_PROGRAM) {
    case 'ghostty':
    case 'WezTerm':
      return true;
    case 'iTerm.app': {
      const [major = 0, minor = 0] = (env.TERM_PROGRAM_VERSION ?? '').split('.').map(Number);
      return major > 3 || (major === 3 && minor >= 6);
    }
    default:
      return false;
  }
}

/** The Program Resume Protocol token: 22 to 64 of `[A-Za-z0-9_-]`. */
function tokenFrom(value: string | undefined): string | null {
  return value && /^[A-Za-z0-9_-]{22,64}$/.test(value) ? value : null;
}

/**
 * Start reporting as `name` (also the stable `app` id: letters, digits and
 * `_.+-`). Safe to call more than once; only the first call counts.
 */
export function startStatus(
  name: string,
  target: number | null = statusTarget(),
  env: NodeJS.ProcessEnv = process.env,
  // Lines are printed to stdout: link them only when that is the terminal.
  linkLines: boolean = target === 1,
): void {
  // This program reports for itself, or not at all; whatever it starts must
  // not report as it, so the token goes even when nothing is reported.
  const token = tokenFrom(env.OSC7577_TOKEN);
  delete env.OSC7577_TOKEN;
  if (fd !== null || target === null) return;
  fd = target;
  app = name.replace(/[^A-Za-z0-9_.+-]/g, '').slice(0, 32) || 'cli';
  progressBar = progressBarSupported(env);
  links = linkLines;
  resumeToken = token;
  // Save the title to restore on exit (xterm title stack; ignored elsewhere).
  write('\x1b[22;2t');
  setTitle(app);
  process.once('exit', finishStatus);
  process.once('SIGTERM', onSigterm);
}

/**
 * SIGTERM ends Node without 'exit'. The tab is cleared and the title restored,
 * but the restart report stays: a terminal or server shutting down sends it,
 * and is the one that brings the program back. The signal is then raised
 * again, unless the program handles SIGTERM itself.
 */
function onSigterm(): void {
  finishStatus(143, { keepResume: true });
  if (process.listenerCount('SIGTERM') === 0) process.kill(process.pid, 'SIGTERM');
}

/** Running, with an optional percentage. */
export function reportWorking(msg: string, progress?: number): void {
  report({ state: 'working', msg, progress });
}

/** Can't go on until the person answers; restores the previous report after. */
export async function whileBlocked<T>(kind: BlockedKind, msg: string, ask: () => Promise<T>): Promise<T> {
  if (fd === null) return ask();
  const before = current;
  report({ state: 'blocked', kind, msg });
  try {
    return await ask();
  } finally {
    // At once: the person just answered and the terminal should know.
    current = before ?? { state: 'working' };
    flush();
  }
}

/** The result to leave behind when the program exits successfully. */
export function reportOutcome(msg: string): void {
  outcome = { state: 'done', msg };
}

/** The reason to leave behind when the program exits with an error. */
export function reportFailure(msg: string): void {
  outcome = { state: 'error', msg };
}

/** The person stopped the program: nothing to look at, nothing failed. */
export function reportCancelled(msg = 'Stopped'): void {
  outcome = { state: 'idle', msg };
}

/** Forget everything; for tests. */
export function resetStatus(): void {
  if (timer) clearTimeout(timer);
  process.off('exit', finishStatus);
  fd = null;
  app = '';
  current = null;
  sentKey = '';
  sentAt = 0;
  timer = null;
  outcome = null;
  progressBar = false;
  links = false;
  resumeToken = null;
  resumeReported = false;
}

function report(next: Report): void {
  if (fd === null) return;
  current = next;
  const coalesce = next.state === 'working' && Date.now() - sentAt < MIN_INTERVAL_MS;
  if (!coalesce) return flush();
  timer ??= setTimeout(flush, MIN_INTERVAL_MS - (Date.now() - sentAt));
  timer.unref?.();
}

function flush(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (fd === null || !current) return;
  const sequence = encodeReport(app, current);
  if (sequence === sentKey) return;
  sentKey = sequence;
  sentAt = Date.now();
  write(sequence);
  if (progressBar) write(progressSequence(current));
  setTitle(current.msg ? `${app}: ${current.msg}${current.progress === undefined ? '' : ` (${current.progress}%)`}` : app);
}

/** On exit: the outcome stays behind for the person to find; the title is restored. */
export function finishStatus(code: number, opts: { keepResume?: boolean } = {}): void {
  if (fd === null) return;
  process.off('SIGTERM', onSigterm);
  if (timer) clearTimeout(timer);
  timer = null;
  const last = opts.keepResume ? null : code !== 0
    ? { state: 'error' as const, msg: outcome?.state === 'error' ? outcome.msg : `Exited with code ${code}` }
    : outcome;
  write(last ? encodeReport(app, last) : `\x1b]7501;state=clear\x1b\\`);
  // The bar belongs to a running program; the outcome above outlives it.
  if (progressBar) write('\x1b]9;4;0\x1b\\');
  // An exit is the person ending the program, or the program ending on its own:
  // nothing to bring back. A restarting terminal ends it with SIGHUP, which
  // skips 'exit', or SIGTERM, so the report stays for it.
  if (!opts.keepResume) clearResume();
  write('\x1b[23;2t');
  fd = null;
}

/** OSC 9;4: 1 normal, 2 error, 3 busy without a percentage, 4 paused, 0 none. */
export function progressSequence(report: Report): string {
  const pct = report.progress === undefined ? undefined : Math.max(0, Math.min(100, Math.floor(report.progress)));
  switch (report.state) {
    case 'working':
      return pct === undefined ? '\x1b]9;4;3\x1b\\' : `\x1b]9;4;1;${pct}\x1b\\`;
    case 'blocked':
      return `\x1b]9;4;4;${pct ?? 0}\x1b\\`;
    case 'error':
      return `\x1b]9;4;2;${pct ?? 0}\x1b\\`;
    default:
      return '\x1b]9;4;0\x1b\\';
  }
}

/** `text` as a link to `url` (OSC 8) where lines go to a terminal; else as is. */
export function link(text: string, url: string): string {
  if (!links || fd === null || /[\u0000-\u001f\u007f-\u009f]/.test(url)) return text;
  return `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\`;
}

/** A path printed as a link to that file, with the host, so a remote file is not taken for a local one. */
export function fileLink(file: string): string {
  const url = pathToFileURL(path.resolve(file));
  url.hostname = hostname();
  return link(file, url.href);
}

/**
 * Tell the terminal how to start this program again after the terminal itself
 * restarts: `argv` from an absolute path or a bare command name, run in `cwd`.
 * Report again whenever the command changes; the terminal keeps the latest.
 * Commands the protocol can't carry clear the earlier report instead.
 */
export function reportResume(argv: readonly string[], cwd: string = process.cwd()): void {
  if (fd === null || !resumeToken) return;
  const [command] = argv;
  const carried = (s: string) => !/[\u0000-\u001f\u007f-\u009f]/.test(s);
  const runnable = command !== undefined && (path.isAbsolute(command) || (!/[/\\]/.test(command) && !command.startsWith('-')));
  if (!runnable || argv.length > MAX_RESUME_ARGS || !argv.every(carried) || !carried(cwd) || !path.isAbsolute(cwd)) {
    return clearResume();
  }
  const b64 = (s: string) => Buffer.from(s).toString('base64');
  const body = `pid=${process.pid}:time=${Math.floor(Date.now() / 1000)}:argv=${argv.map(b64).join(',')}:cwd=${b64(cwd)}`;
  const sequence = signedResume(body, resumeToken);
  if (Buffer.byteLength(sequence) > MAX_RESUME_REPORT_BYTES) return clearResume();
  write(sequence);
  resumeReported = true;
}

/** Nothing to bring back any more. */
export function clearResume(): void {
  if (fd === null || !resumeToken || !resumeReported) return;
  write(signedResume(`pid=${process.pid}:time=${Math.floor(Date.now() / 1000)}:clear=1`, resumeToken));
  resumeReported = false;
}

/** One OSC 7577 report: `body`, then the SHA-256 of the body and the token (never the token itself). */
export function signedResume(body: string, token: string): string {
  const mac = createHash('sha256').update(`${body}:${token}`).digest('hex');
  return `\x1b]7577;${body}:mac=${mac}\x1b\\`;
}

/** One OSC 7501 report. */
export function encodeReport(appId: string, report: Report): string {
  const pairs = [`state=${report.state}`, `app=${appId}`];
  if (report.state === 'blocked' && report.kind) pairs.push(`kind=${report.kind}`);
  if ((report.state === 'working' || report.state === 'blocked') && report.progress !== undefined) {
    pairs.push(`progress=${Math.max(0, Math.min(100, Math.floor(report.progress)))}`);
  }
  const msg = report.msg && plain(report.msg, MAX_MESSAGE_CHARS);
  if (msg) pairs.push(`msg=${Buffer.from(msg).toString('base64')}`);
  return `\x1b]7501;${pairs.join(':')}\x1b\\`;
}

function setTitle(title: string): void {
  write(`\x1b]2;${plain(title, MAX_TITLE_CHARS)}\x1b\\`);
}

/** One line of text without control characters or terminal escapes. */
function plain(text: string, max: number): string {
  const line = text
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // By code points, so a cut never splits a surrogate pair.
  const chars = Array.from(line);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : line;
}

function write(sequence: string): void {
  if (fd === null) return;
  try {
    writeSync(fd, sequence);
  } catch {
    // Status is optional: a closed terminal must not stop the program.
  }
}

/** Percentage of `done` out of `total`, or nothing when there is no total. */
export function percentOf(done: number, total: number): number | undefined {
  return total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : undefined;
}
