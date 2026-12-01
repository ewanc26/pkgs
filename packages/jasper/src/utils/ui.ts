/**
 * CLI UI utilities (spinners, headers, key-value display)
 */
import { configureSpinner } from "@ewanc26/tui";

// Outcome lines from the spinner are indented under the section headings.
configureSpinner({ indent: "  " });
export {
  startSpinner,
  updateSpinner,
  succeedSpinner,
  failSpinner,
  warnSpinner,
  stopSpinner,
} from "@ewanc26/tui";

/**
 * Display a header
 */
export function header(title: string): void {
  console.log("");
  console.log("\x1b[1m" + title + "\x1b[0m");
  console.log("");
}

/**
 * Display a key-value pair
 */
export function keyValue(key: string, value: string): void {
  console.log(`  \x1b[90m${key}:\x1b[0m ${value}`);
}

/**
 * Display info message
 */
export function info(message: string): void {
  console.log(`  ${message}`);
}

/**
 * Display warning message
 */
export function warning(message: string): void {
  console.log(`  \x1b[33m⚠️  ${message}\x1b[0m`);
}

/**
 * Print blank line
 */
export function blank(): void {
  console.log("");
}
