/**
 * Shared local save-directory resolution for pkgs' write-capable CLI tools.
 *
 * Node-only — deliberately not re-exported from `index.ts`, which stays
 * environment-agnostic for browser consumers (e.g. malachite-web).
 * Import via `@ewanc26/croft-click-core/paths`.
 *
 * Every tool used to keep its own dotfile directly under the home directory
 * (~/.malachite, ~/.jasper, ...). They now share one root, ewanc26/<tool>,
 * so credentials, logs, and caches only need to be found/backed up/cleaned
 * up in one place. The root is `EWANC26_STATE_DIR` when set, else
 * `$XDG_STATE_HOME/ewanc26` when XDG_STATE_HOME is an absolute path, else
 * ~/.local/state/ewanc26 (the XDG default).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function getEwanc26RootDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.EWANC26_STATE_DIR) return env.EWANC26_STATE_DIR;
  // The XDG spec says to ignore a relative path.
  const xdgState = env.XDG_STATE_HOME;
  if (xdgState && path.isAbsolute(xdgState)) return path.join(xdgState, 'ewanc26');
  return path.join(os.homedir(), '.local', 'state', 'ewanc26');
}

/**
 * Resolve a tool's state directory under the shared root.
 *
 * If the unified directory doesn't exist yet but an older one does
 * (`~/.ewanc26/<tool>` before XDG_STATE_HOME was honoured, `~/.<tool>`, or
 * the transitional `~/.pkgs/<tool>`), it is moved into place so existing
 * credentials/logs/state survive the switch without user action. A parent
 * directory left empty by the move is removed.
 */
export function getToolStateDir(tool: string, env: NodeJS.ProcessEnv = process.env): string {
  const target = path.join(getEwanc26RootDir(env), tool);

  if (!fs.existsSync(target)) {
    const home = os.homedir();
    const legacyCandidates = [
      // Not when EWANC26_STATE_DIR is set: an explicit folder, such as a test's
      // temporary one, never takes the user's state.
      ...(env.EWANC26_STATE_DIR ? [] : [path.join(home, '.ewanc26', tool)]),
      path.join(home, `.${tool}`),
      path.join(home, '.pkgs', tool),
    ];

    for (const legacy of legacyCandidates) {
      if (legacy !== target && fs.existsSync(legacy)) {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        moveDir(legacy, target);
        removeIfEmpty(path.dirname(legacy), home);
        break;
      }
    }
  }

  return target;
}

/**
 * Move `from` to `to` so that `to` only ever appears complete. Across file
 * systems the copy goes to a temporary folder beside `to` first: a run that
 * is killed or runs out of space mid-copy leaves no half-filled `to` that a
 * later run would take as done. If another run moved it first, its result
 * is used.
 */
function moveDir(from: string, to: string): void {
  try {
    fs.renameSync(from, to);
    return;
  } catch (error) {
    if (movedByAnotherRun(error, to)) return;
    // XDG_STATE_HOME can be on another file system than the home directory.
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
  }
  const temp = path.join(path.dirname(to), `.${path.basename(to)}.tmp-${process.pid}`);
  try {
    fs.rmSync(temp, { recursive: true, force: true });
    fs.cpSync(from, temp, { recursive: true, preserveTimestamps: true });
    fs.renameSync(temp, to);
  } catch (error) {
    fs.rmSync(temp, { recursive: true, force: true });
    if (movedByAnotherRun(error, to)) return;
    throw error;
  }
  fs.rmSync(from, { recursive: true, force: true });
}

/** Two runs started together both try the move; the second finds it done. */
function movedByAnotherRun(error: unknown, to: string): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return (code === 'ENOENT' || code === 'ENOTEMPTY' || code === 'EEXIST') && fs.existsSync(to);
}

function removeIfEmpty(dir: string, home: string): void {
  if (dir === home) return;
  try {
    fs.rmdirSync(dir);
  } catch {
    // Not empty, or already gone.
  }
}
