/**
 * Spinner for one-off steps. Inside the terminal interface it shows as the
 * status line; otherwise it is an ora spinner on the console.
 */
import ora, { type Ora } from 'ora';
import chalk from 'chalk';
import { getTui } from './session.js';
import { reportWorking } from './status.js';

let currentSpinner: Ora | null = null;
/** The label on the terminal interface's spinner, when it is showing one. */
let tuiStatus: string | null = null;
let indent = '';

/**
 * Set the prefix for outcome lines (`✔ done`) printed when the interface's
 * spinner ends. The default is no indent.
 */
export function configureSpinner(options: { indent?: string }): void {
  indent = options.indent ?? '';
}

/** Clear the interface's spinner and leave an outcome line behind. */
function endTuiStatus(mark?: string, text?: string): boolean {
  const tui = getTui();
  if (!tui || tuiStatus === null) return false;
  tui.status(null);
  if (mark) console.log(`${indent}${mark} ${text ?? tuiStatus}`);
  tuiStatus = null;
  return true;
}

/** Start a spinner, replacing any that is already running. */
export function startSpinner(text: string): void {
  stopSpinner();
  reportWorking(text);
  const tui = getTui();
  if (tui) {
    tuiStatus = text;
    tui.status(text);
    return;
  }
  currentSpinner = ora({ text, color: 'cyan', spinner: 'dots' }).start();
}

/** Change the text of the running spinner. */
export function updateSpinner(text: string): void {
  if (tuiStatus !== null || currentSpinner) reportWorking(text);
  if (tuiStatus !== null) {
    tuiStatus = text;
    getTui()?.status(text);
  }
  if (currentSpinner) {
    currentSpinner.text = text;
  }
}

/** Stop the spinner and mark it as done. */
export function succeedSpinner(text?: string): void {
  if (endTuiStatus(chalk.green('✔'), text)) return;
  if (currentSpinner) {
    currentSpinner.succeed(text);
    currentSpinner = null;
  }
}

/** Stop the spinner and mark it as failed. */
export function failSpinner(text?: string): void {
  if (endTuiStatus(chalk.red('✖'), text)) return;
  if (currentSpinner) {
    currentSpinner.fail(text);
    currentSpinner = null;
  }
}

/** Stop the spinner and mark it as a warning. */
export function warnSpinner(text?: string): void {
  if (endTuiStatus(chalk.yellow('⚠'), text)) return;
  if (currentSpinner) {
    currentSpinner.warn(text);
    currentSpinner = null;
  }
}

/** Stop the spinner without an outcome line. */
export function stopSpinner(): void {
  if (endTuiStatus()) return;
  if (currentSpinner) {
    currentSpinner.stop();
    currentSpinner = null;
  }
}
