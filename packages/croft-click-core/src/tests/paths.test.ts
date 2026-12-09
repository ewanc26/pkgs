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
  it('uses ~/.ewanc26 without XDG_STATE_HOME', () => {
    assert.equal(getEwanc26RootDir({}), path.join(home, '.ewanc26'));
  });

  it('uses $XDG_STATE_HOME/ewanc26 when it is set', () => {
    const xdg = path.join(home, '.local', 'state');
    assert.equal(getEwanc26RootDir({ XDG_STATE_HOME: xdg }), path.join(xdg, 'ewanc26'));
  });

  it('ignores an empty or relative XDG_STATE_HOME, as the spec says', () => {
    assert.equal(getEwanc26RootDir({ XDG_STATE_HOME: '' }), path.join(home, '.ewanc26'));
    assert.equal(getEwanc26RootDir({ XDG_STATE_HOME: 'state' }), path.join(home, '.ewanc26'));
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

  it('leaves ~/.ewanc26 alone without XDG_STATE_HOME', () => {
    const legacy = path.join(home, '.ewanc26', 'malachite');
    fs.mkdirSync(legacy, { recursive: true });

    assert.equal(getToolStateDir('malachite', {}), legacy);
    assert.equal(fs.existsSync(legacy), true);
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
});
