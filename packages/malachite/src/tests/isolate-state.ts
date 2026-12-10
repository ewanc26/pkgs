/**
 * Loaded with `--import` before every test file, so nothing a test writes
 * (the rate-limit ledger, import progress, logs, caches) lands in the real
 * state folder. HOME moves too, so a legacy `~/.malachite` is never migrated
 * into the temporary one.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'malachite-test-'));
fs.mkdirSync(path.join(root, 'home'));

process.env.EWANC26_STATE_DIR = path.join(root, 'state');
process.env.HOME = path.join(root, 'home');
process.env.USERPROFILE = path.join(root, 'home');
delete process.env.XDG_STATE_HOME;

process.on('exit', () => {
  fs.rmSync(root, { recursive: true, force: true });
});
