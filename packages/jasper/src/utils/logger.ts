/**
 * Jasper logs through the logger every croft.click CLI shares; browser bundles
 * alias this file to ../lib/browser-logger.ts.
 */
import path from "path";
import { getToolStateDir } from "@ewanc26/croft-click-core/paths";

export { log, Logger, LogLevel, setGlobalLogger, getLogger } from "@ewanc26/tui/log";

/** Jasper's data directory, under the shared ~/.local/state/ewanc26 root with every other tool's state. */
export function getJasperDir(): string {
  return getToolStateDir("jasper");
}

export function getJasperLogsDir(): string {
  return path.join(getJasperDir(), "logs");
}
