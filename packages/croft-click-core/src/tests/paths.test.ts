import { after, afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getEwanc26RootDir, getToolStateDir } from '../paths.js';

const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ewanc26-paths-')));
after(() => fs.rmSync(temp, { recursive: true, force: true }));

// os.homedir() follows HOME, so every test gets its own fake home.
const realHome = process.env.HOME;
let home: string;
let n = 0;
beforeEach(() => {
  home = path.join(temp, `home-${n++}`);
  fs.mkdirSync(home, { recursive: true });
  process.env.HOME = home;
});
afterEach(() => {
  process.env.HOME = realHome;
});

describe('getEwanc26RootDir', () => {
  it('uses ~/.local/state/ewanc26 without XDG_STATE_HOME', () => {
    assert.equal(getEwanc26RootDir({}), path.join(home, '.local', 'state', 'ewanc26'));
  });

  it('uses $XDG_STATE_HOME/ewanc26 when it is set', () => {
    const xdg = path.join(home, '.local', 'state');
    assert.equal(getEwanc26RootDir({ XDG_STATE_HOME: xdg }), path.join(xdg, 'ewanc26'));
  });

  it('ignores an empty or relative XDG_STATE_HOME, as the spec says', () => {
    const fallback = path.join(home, '.local', 'state', 'ewanc26');
    assert.equal(getEwanc26RootDir({ XDG_STATE_HOME: '' }), fallback);
    assert.equal(getEwanc26RootDir({ XDG_STATE_HOME: 'state' }), fallback);
  });

  it('prefers EWANC26_STATE_DIR over XDG_STATE_HOME', () => {
    const env = { EWANC26_STATE_DIR: '/srv/ewanc26', XDG_STATE_HOME: '/xdg' };
    assert.equal(getEwanc26RootDir(env), '/srv/ewanc26');
  });
});

describe('getToolStateDir', () => {
  it('moves ~/.ewanc26/<tool> under XDG_STATE_HOME and removes the empty ~/.ewanc26', () => {
    const legacy = path.join(home, '.ewanc26', 'malachite');
    fs.mkdirSync(legacy, { recursive: true });
    fs.writeFileSync(path.join(legacy, 'oauth.json'), '{}');
    const xdg = path.join(home, '.local', 'state');

    const dir = getToolStateDir('malachite', { XDG_STATE_HOME: xdg });

    assert.equal(dir, path.join(xdg, 'ewanc26', 'malachite'));
    assert.equal(fs.readFileSync(path.join(dir, 'oauth.json'), 'utf8'), '{}');
    assert.equal(fs.existsSync(path.join(home, '.ewanc26')), false);
  });

  it("keeps ~/.ewanc26 while another tool's state is still in it", () => {
    fs.mkdirSync(path.join(home, '.ewanc26', 'malachite'), { recursive: true });
    fs.mkdirSync(path.join(home, '.ewanc26', 'jasper'), { recursive: true });
    const xdg = path.join(home, '.local', 'state');

    getToolStateDir('malachite', { XDG_STATE_HOME: xdg });

    assert.equal(fs.existsSync(path.join(home, '.ewanc26', 'jasper')), true);
    assert.equal(fs.existsSync(path.join(xdg, 'ewanc26', 'malachite')), true);
  });

  it('moves ~/.ewanc26/<tool> to the XDG default when XDG_STATE_HOME is unset', () => {
    const legacy = path.join(home, '.ewanc26', 'malachite');
    fs.mkdirSync(legacy, { recursive: true });

    const dir = getToolStateDir('malachite', {});

    assert.equal(dir, path.join(home, '.local', 'state', 'ewanc26', 'malachite'));
    assert.equal(fs.existsSync(dir), true);
    assert.equal(fs.existsSync(legacy), false);
  });

  it("never moves ~/.ewanc26/<tool> into an explicit EWANC26_STATE_DIR", () => {
    const legacy = path.join(home, '.ewanc26', 'malachite');
    fs.mkdirSync(legacy, { recursive: true });
    const explicit = path.join(home, 'explicit');

    assert.equal(getToolStateDir('malachite', { EWANC26_STATE_DIR: explicit }), path.join(explicit, 'malachite'));
    assert.equal(fs.existsSync(legacy), true);
  });

  it('still moves a per-tool ~/.<tool> folder under XDG_STATE_HOME', () => {
    fs.mkdirSync(path.join(home, '.jasper'));
    const xdg = path.join(home, '.local', 'state');

    const dir = getToolStateDir('jasper', { XDG_STATE_HOME: xdg });

    assert.equal(fs.existsSync(dir), true);
    assert.equal(fs.existsSync(path.join(home, '.jasper')), false);
  });

  describe('across file systems', () => {
    const realRename = fs.renameSync;
    const realCopy = fs.cpSync;
    afterEach(() => {
      fs.renameSync = realRename;
      fs.cpSync = realCopy;
    });
    // The first rename, from the home folder, fails as it would across devices.
    const crossDevice = (from: string) => {
      fs.renameSync = ((a: fs.PathLike, b: fs.PathLike) => {
        if (String(a) === from) throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' });
        return realRename(a, b);
      }) as typeof fs.renameSync;
    };

    it('copies through a temporary folder and leaves nothing behind', () => {
      const legacy = path.join(home, '.ewanc26', 'malachite');
      fs.mkdirSync(legacy, { recursive: true });
      fs.writeFileSync(path.join(legacy, 'oauth.json'), '{}');
      const xdg = path.join(home, '.local', 'state');
      crossDevice(legacy);

      const dir = getToolStateDir('malachite', { XDG_STATE_HOME: xdg });

      assert.equal(fs.readFileSync(path.join(dir, 'oauth.json'), 'utf8'), '{}');
      assert.deepEqual(fs.readdirSync(path.dirname(dir)), ['malachite']);
      assert.equal(fs.existsSync(path.join(home, '.ewanc26')), false);
    });

    it('leaves no half-copied folder when the copy fails, so the next run tries again', () => {
      const legacy = path.join(home, '.ewanc26', 'malachite');
      fs.mkdirSync(legacy, { recursive: true });
      fs.writeFileSync(path.join(legacy, 'oauth.json'), '{}');
      const xdg = path.join(home, '.local', 'state');
      crossDevice(legacy);
      fs.cpSync = ((source: string, destination: string) => {
        fs.mkdirSync(destination, { recursive: true });
        throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' });
      }) as typeof fs.cpSync;

      assert.throws(() => getToolStateDir('malachite', { XDG_STATE_HOME: xdg }), /ENOSPC/);
      assert.deepEqual(fs.readdirSync(path.join(xdg, 'ewanc26')), []);
      assert.equal(fs.existsSync(path.join(legacy, 'oauth.json')), true);

      fs.cpSync = realCopy;
      const dir = getToolStateDir('malachite', { XDG_STATE_HOME: xdg });
      assert.equal(fs.readFileSync(path.join(dir, 'oauth.json'), 'utf8'), '{}');
    });

    it('uses the folder another run moved first', () => {
      const legacy = path.join(home, '.ewanc26', 'malachite');
      fs.mkdirSync(legacy, { recursive: true });
      const xdg = path.join(home, '.local', 'state');
      const target = path.join(xdg, 'ewanc26', 'malachite');
      // The other run wins between this run's check and its rename.
      fs.renameSync = ((a: fs.PathLike, b: fs.PathLike) => {
        realRename(a, b);
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      }) as typeof fs.renameSync;

      assert.equal(getToolStateDir('malachite', { XDG_STATE_HOME: xdg }), target);
      assert.equal(fs.existsSync(target), true);
    });
  });
});
