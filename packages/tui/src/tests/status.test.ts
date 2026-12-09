import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  encodeReport,
  fileLink,
  finishStatus,
  link,
  progressBarSupported,
  reportResume,
  signedResume,
  reportCancelled,
  reportFailure,
  reportOutcome,
  reportWorking,
  resetStatus,
  startStatus,
  statusTarget,
  whileBlocked,
} from '../status.js';

const decode = (sequence: string) => {
  const body = /\x1b\]7501;(.*?)\x1b\\/.exec(sequence)![1]!;
  const pairs = Object.fromEntries(body.split(':').map((pair) => pair.split('=', 2) as [string, string]));
  if (pairs.msg) pairs.msg = Buffer.from(pairs.msg, 'base64').toString('utf8');
  return pairs;
};

/** Start reporting into a file; returns a reader for everything written. */
function capture(env: NodeJS.ProcessEnv = {}, linkLines = false): () => { reports: Record<string, string>[]; titles: string[]; raw: string } {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tui-status-')), 'tty');
  startStatus('malachite', fs.openSync(file, 'w'), env, linkLines);
  return () => {
    const raw = fs.readFileSync(file, 'utf8');
    return {
      raw,
      reports: [...raw.matchAll(/\x1b\]7501;.*?\x1b\\/g)].map((m) => decode(m[0])),
      titles: [...raw.matchAll(/\x1b\]2;(.*?)\x1b\\/g)].map((m) => m[1]!),
    };
  };
}

describe('program status', () => {
  beforeEach(() => resetStatus());

  it('encodes a report as the protocol asks', () => {
    const sequence = encodeReport('malachite', { state: 'working', msg: 'Tidy: 5 / 10\nupdated', progress: 50.7 });
    assert.match(sequence, /^\x1b\]7501;state=working:app=malachite:progress=50:msg=[A-Za-z0-9+/=]+\x1b\\$/);
    assert.equal(decode(sequence).msg, 'Tidy: 5 / 10 updated', 'control characters never reach the terminal');
    assert.doesNotMatch(encodeReport('m', { state: 'done', progress: 10, kind: 'question' }), /progress|kind/);
  });

  it('reports only to a terminal, and not in CI or when turned off', () => {
    const tty = { isTTY: true };
    assert.equal(statusTarget({}, tty, {}), 1);
    assert.equal(statusTarget({}, {}, tty), 2);
    assert.equal(statusTarget({}, {}, {}), null);
    assert.equal(statusTarget({ CI: '1' }, tty, tty), null);
    assert.equal(statusTarget({ TERM: 'dumb' }, tty, tty), null);
    assert.equal(statusTarget({ NO_PROGRAM_STATUS: '1' }, tty, tty), null);
    assert.equal(statusTarget({ NO_PROGRAM_STATUS: '0' }, tty, tty), 1);
  });

  it('saves the title, shows progress in it, and restores it on exit', () => {
    const read = capture();
    reportWorking('Publishing', 40);
    finishStatus(0);
    const { raw, titles } = read();
    assert.ok(raw.startsWith('\x1b[22;2t'), 'pushes the title first');
    assert.ok(raw.endsWith('\x1b[23;2t'), 'pops it last');
    assert.deepEqual(titles, ['malachite', 'malachite: Publishing (40%)']);
  });

  it('is blocked while a question waits, then goes back to what it was doing', async () => {
    const read = capture();
    reportWorking('Planning');
    const answer = await whileBlocked('permission', 'Update 3 records?', async () => {
      assert.deepEqual(read().reports.at(-1), { state: 'blocked', app: 'malachite', kind: 'permission', msg: 'Update 3 records?' });
      return true;
    });
    assert.equal(answer, true);
    assert.deepEqual(read().reports.at(-1), { state: 'working', app: 'malachite', msg: 'Planning' });
  });

  it('coalesces a burst of progress into the latest report', async () => {
    const read = capture();
    for (let i = 1; i <= 50; i++) reportWorking(`Step ${i}`, i * 2);
    assert.equal(read().reports.length, 1);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(read().reports.at(-1)!.msg, 'Step 50');
  });

  it('leaves the outcome behind on exit', () => {
    let read = capture();
    reportOutcome('Updated 12 records');
    finishStatus(0);
    assert.deepEqual(read().reports.at(-1), { state: 'done', app: 'malachite', msg: 'Updated 12 records' });

    resetStatus();
    read = capture();
    reportFailure('PDS refused the session');
    finishStatus(1);
    assert.deepEqual(read().reports.at(-1), { state: 'error', app: 'malachite', msg: 'PDS refused the session' });

    resetStatus();
    read = capture();
    reportCancelled();
    finishStatus(0);
    assert.equal(read().reports.at(-1)!.state, 'idle');

    resetStatus();
    read = capture();
    finishStatus(0);
    assert.match(read().raw, /\x1b\]7501;state=clear\x1b\\/, 'a quick command leaves nothing behind');
  });

  it('draws a progress bar only in terminals known to read OSC 9;4, and removes it on exit', () => {
    assert.equal(progressBarSupported({ TERM_PROGRAM: 'ghostty' }), true);
    assert.equal(progressBarSupported({ WT_SESSION: 'x' }), true);
    assert.equal(progressBarSupported({ REX_BLOCK: 'b1' }), true);
    assert.equal(progressBarSupported({ TERM_PROGRAM: 'iTerm.app', TERM_PROGRAM_VERSION: '3.6.2' }), true);
    assert.equal(progressBarSupported({ TERM_PROGRAM: 'iTerm.app', TERM_PROGRAM_VERSION: '3.5.11' }), false, 'shows OSC 9 as a notification');
    assert.equal(progressBarSupported({ TERM: 'xterm-kitty' }), false);

    let read = capture({ TERM_PROGRAM: 'ghostty' });
    reportWorking('Publishing', 40);
    finishStatus(0);
    assert.deepEqual([...read().raw.matchAll(/\x1b\]9;4;([0-9;]*)\x1b\\/g)].map((m) => m[1]), ['1;40', '0']);

    resetStatus();
    read = capture({});
    reportWorking('Publishing', 40);
    finishStatus(0);
    assert.doesNotMatch(read().raw, /\x1b\]9;/);
  });

  it('links text only where lines reach the terminal', () => {
    assert.equal(link('docs', 'https://example.com'), 'docs', 'not started');
    capture({}, true);
    assert.equal(link('docs', 'https://example.com'), '\x1b]8;;https://example.com\x1b\\docs\x1b]8;;\x1b\\');
    assert.match(fileLink('/tmp/plan file.jsonl'), new RegExp(`\\]8;;file://${os.hostname()}/tmp/plan%20file\\.jsonl\\x1b`, 'i'));
    resetStatus();
    capture({}, false);
    assert.equal(link('docs', 'https://example.com'), 'docs');
  });

  it('signs resume reports as the protocol examples do', () => {
    const token = 'dummy-token-replace-me';
    assert.ok(signedResume('pid=74877:time=1795543200:clear=1', token)
      .endsWith(':mac=c30603369f98fef581a4098be889175b0c74f0641e49f8b25f4326cb38f97c93\x1b\\'));
    assert.ok(signedResume('pid=74877:time=1795543200:argv=bnZpbQ==,LVM=,L2hvbWUvdXNlci8ubG9jYWwvc3RhdGUvbnZpbS9zZXNzaW9ucy84ZjJjMWQudmlt', token)
      .endsWith(':mac=9dbb99bfb856749a87563839d7ce9062818d78cf25909db93f309e0cd3b1909b\x1b\\'));
  });

  it('reports how to resume only with a token, keeps the token to itself, and clears on exit', () => {
    const resumes = (raw: string) => [...raw.matchAll(/\x1b\]7577;(.*?):mac=[0-9a-f]{64}\x1b\\/g)].map((m) => m[1]!);
    const token = 'abcdefghijklmnopqrstuvwxyz012345';

    let read = capture({});
    reportResume(['/usr/bin/malachite', '-m', 'tidy']);
    assert.deepEqual(resumes(read().raw), [], 'no token, no report');

    resetStatus();
    const env: NodeJS.ProcessEnv = { OSC7577_TOKEN: token };
    read = capture(env);
    assert.equal(env.OSC7577_TOKEN, undefined, 'not passed on to children');
    reportResume(['/usr/bin/malachite', '-m', 'tidy', '--yes'], '/home/me');
    const [body] = resumes(read().raw);
    const pairs = Object.fromEntries(body!.split(':').map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]));
    assert.equal(pairs.pid, String(process.pid));
    assert.deepEqual(pairs.argv!.split(',').map((a) => Buffer.from(a, 'base64').toString()), ['/usr/bin/malachite', '-m', 'tidy', '--yes']);
    assert.equal(Buffer.from(pairs.cwd!, 'base64').toString(), '/home/me');
    assert.ok(!read().raw.includes(token), 'only the hash leaves the program');

    reportResume(['./malachite']);
    assert.match(resumes(read().raw).at(-1)!, /clear=1$/, 'a relative path cannot be resumed, so the old command goes');
    reportResume(['malachite', '-m', 'tidy']);
    finishStatus(0);
    assert.match(resumes(read().raw).at(-1)!, /clear=1$/, 'an exit leaves nothing to resume');
  });

  it('drops the token even when nothing is reported', () => {
    const env: NodeJS.ProcessEnv = { OSC7577_TOKEN: 'abcdefghijklmnopqrstuvwxyz012345' };
    startStatus('malachite', null, env);
    assert.equal(env.OSC7577_TOKEN, undefined);
  });

  it('on SIGTERM clears the tab and restores the title, but keeps the restart', () => {
    const env: NodeJS.ProcessEnv = { OSC7577_TOKEN: 'abcdefghijklmnopqrstuvwxyz012345', TERM_PROGRAM: 'ghostty' };
    const read = capture(env);
    reportWorking('Tidy: 5 / 10', 50);
    reportResume(['/usr/bin/malachite', '-m', 'tidy']);
    finishStatus(143, { keepResume: true });
    const { raw, reports } = read();
    assert.equal(reports.at(-1)!.state, 'clear');
    assert.ok(raw.includes('\x1b]9;4;0\x1b\\'), 'the progress bar goes');
    assert.ok(raw.endsWith('\x1b[23;2t'), 'the title is restored');
    assert.doesNotMatch(raw, /\x1b\]7577;[^\x1b]*clear=1/, 'the restart report stays');
  });

  it('shortens a long title without splitting a character', () => {
    const read = capture();
    reportWorking('😀'.repeat(200));
    finishStatus(0);
    const title = read().titles.at(-1)!;
    assert.match(title, /😀…$/, 'the title was cut');
    assert.doesNotMatch(title, /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/);
  });
});
