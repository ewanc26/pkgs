/**
 * The command that brings a publish back after the terminal restarts (see
 * `reportResume` in @ewanc26/tui). A rerun is safe because publishing writes
 * each document with a deterministic key, so a document already written is
 * updated, not duplicated.
 */
import { accessSync, constants } from 'node:fs'
import path from 'node:path'

/**
 * This program as it was started: the script itself when it can run, else node
 * and the script. Windows can't run a .js file directly, so it always uses node.
 */
export function selfCommand(
  script: string | undefined,
  execPath: string,
  platform: NodeJS.Platform = process.platform,
  canExecute: (file: string) => boolean = (file) => {
    try {
      accessSync(file, constants.X_OK)
      return true
    } catch {
      return false
    }
  },
): string[] {
  if (!script) return []
  const resolved = path.resolve(script)
  if (platform === 'win32') return [execPath, resolved]
  return canExecute(resolved) ? [resolved] : [execPath, resolved]
}

/**
 * The restart command: the same program and flags, carrying on the saved import
 * with `--yes`, as the person already said yes to this publish. `limitLeft` is
 * what remains of `--limit`, so a restart does not start the count again.
 */
export function restartArgv(
  argv: readonly string[],
  self: readonly string[],
  limitLeft?: number,
): string[] {
  const kept = argv.filter((arg, i) => {
    if (arg === '--yes' || arg === '--resume') return false
    if (limitLeft === undefined) return true
    return arg !== '--limit' && argv[i - 1] !== '--limit' && !arg.startsWith('--limit=')
  })
  const limit = limitLeft === undefined ? [] : ['--limit', String(limitLeft)]
  return [...self, ...kept, ...limit, '--resume', '--yes']
}
