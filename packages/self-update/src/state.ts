import { mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { cleanVersion } from './version.js';

export interface State {
  checkedAt?: number;
  latest?: string;
}

// The same root the tools keep their other state in (croft-click-core/paths).
function stateRoot(env: NodeJS.ProcessEnv): string {
  if (env.EWANC26_STATE_DIR) return env.EWANC26_STATE_DIR;
  const xdgState = env.XDG_STATE_HOME;
  if (xdgState && isAbsolute(xdgState)) return join(xdgState, 'ewanc26');
  return join(homedir(), '.local', 'state', 'ewanc26');
}

export function statePath(name: string, env: NodeJS.ProcessEnv): string {
  return join(stateRoot(env), 'self-update', stateFile(name));
}

function stateFile(name: string): string {
  return `${name.replace('@', '').replace('/', '-')}.json`;
}

// The file only caches the last update check, so once the root moves off
// ~/.ewanc26, an old one there is removed rather than moved, along
// with folders left empty. An explicit EWANC26_STATE_DIR leaves it alone.
function removeLegacyState(name: string, env: NodeJS.ProcessEnv): void {
  const legacyRoot = join(homedir(), '.ewanc26');
  if (env.EWANC26_STATE_DIR || stateRoot(env) === legacyRoot) return;
  const legacyDir = join(legacyRoot, 'self-update');
  rmSync(join(legacyDir, stateFile(name)), { force: true });
  for (const dir of [legacyDir, legacyRoot]) {
    try {
      rmdirSync(dir);
    } catch {
      return;
    }
  }
}

export function readState(name: string, env: NodeJS.ProcessEnv = process.env): State {
  try {
    const raw = JSON.parse(readFileSync(statePath(name, env), 'utf8')) as State;
    return {
      checkedAt: typeof raw.checkedAt === 'number' ? raw.checkedAt : undefined,
      latest: typeof raw.latest === 'string' ? (cleanVersion(raw.latest) ?? undefined) : undefined,
    };
  } catch {
    return {};
  }
}

export function writeState(name: string, state: State, env: NodeJS.ProcessEnv = process.env): boolean {
  try {
    const path = statePath(name, env);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(state));
  } catch {
    return false;
  }
  try {
    removeLegacyState(name, env);
  } catch {
    // The new state is written; an old copy left behind is harmless.
  }
  return true;
}
