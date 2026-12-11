#!/usr/bin/env node

/**
 * Rate Limit Monitor - Check current rate limiting status
 * 
 * Usage:
 *   node scripts/rate-limit-monitor.js
 *   npm run monitor:rate-limit
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Get state directory (matching packages/croft-click-core/src/paths.ts logic)
function getMalachiteStateDir() {
  const home = process.env.HOME || process.env.USERPROFILE || '';
  const xdgState = process.env.XDG_STATE_HOME;
  const root = process.env.EWANC26_STATE_DIR
    || (xdgState && path.isAbsolute(xdgState) ? path.join(xdgState, 'ewanc26') : path.join(home, '.local', 'state', 'ewanc26'));
  const target = path.join(root, 'malachite');

  // The CLI moves ~/.ewanc26/malachite (unless EWANC26_STATE_DIR is set), legacy
  // ~/.malachite and the transitional ~/.pkgs/malachite into place on its
  // first run after the update; fall back to those paths here so the monitor
  // still works if it's run before that.
  const legacyCandidates = [
    ...(process.env.EWANC26_STATE_DIR ? [] : [path.join(home, '.ewanc26', 'malachite')]),
    path.join(home, '.malachite'),
    path.join(home, '.pkgs', 'malachite'),
  ].filter((p) => p !== target);
  if (!fs.existsSync(target)) {
    const legacy = legacyCandidates.find((p) => fs.existsSync(p));
    if (legacy) return legacy;
  }

  return target;
}

const malachiteDir = getMalachiteStateDir();
const importDir = path.join(malachiteDir, 'state');

/** The CREATE/UPDATE/DELETE budget a PDS enforces per account and does not advertise. */
const DAILY_POINTS = 35_000;
const DAILY_WINDOW_SECONDS = 86_400;
/** Share of it malachite leaves for other apps (STANDARD_DAILY_WRITE_BUDGET.reserve). */
const DAILY_RESERVE = 0.15;

const now = Math.floor(Date.now() / 1000);

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    console.log(`❌ Could not read ${path.basename(file)}: ${error.message}`);
    return null;
  }
}

function listFiles(dir, pattern) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => pattern.test(name)).sort().map((name) => path.join(dir, name));
}

function duration(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

function bar(fraction) {
  const width = 40;
  const used = Math.min(width, Math.max(0, Math.round(fraction * width)));
  return '█'.repeat(used) + '░'.repeat(width - used);
}

function percent(fraction) {
  return `${(fraction * 100).toFixed(1)}%`;
}

/**
 * `rate-limit-v2.json` is the shared ledger of older versions; newer ones keep
 * `rate-limit-v2.<account>.json` per account, the DID's `:` replaced by `_`.
 */
function accountLabel(file) {
  const match = /^rate-limit-v2\.(.+)\.json$/.exec(path.basename(file));
  return match ? match[1].replace(/^did_(plc|web)_/, 'did:$1:') : 'shared (older versions)';
}

const rateLimitFiles = listFiles(malachiteDir, /^rate-limit-v2(\..+)?\.json$/);
const importFiles = listFiles(importDir, /^import-.+\.json$/);
let lowestDailyLeft = null;

console.log('═══════════════════════════════════════════════');
console.log('  Malachite Rate Limit Monitor');
console.log('═══════════════════════════════════════════════\n');

console.log('📊 Rate Limit Status');
console.log('─────────────────────────────────────────────');

if (rateLimitFiles.length === 0) {
  console.log('Status: No rate limit data available yet');
  console.log('        (Will be created after the first write)\n');
}

for (const file of rateLimitFiles) {
  const data = readJson(file);
  if (!data) continue;
  console.log(`Account:   ${accountLabel(file)}`);

  if (data.blockedUntil && data.blockedUntil > now) {
    console.log(`⛔ Blocked by the server for ${duration(data.blockedUntil - now)} more`);
  }

  // The hourly window the server advertises in its rate-limit headers.
  const state = data.state;
  if (state && state.limit > 0) {
    const expired = state.resetAt <= now;
    const remaining = expired ? state.limit : state.remaining;
    console.log(`Window:    ${remaining.toLocaleString()} of ${state.limit.toLocaleString()} points left (${duration(state.windowSeconds)} window)`);
    console.log(`           [${bar((state.limit - remaining) / state.limit)}] ${percent((state.limit - remaining) / state.limit)} used`);
    console.log(expired ? '           Window has reset since the last write' : `           Resets in ${duration(state.resetAt - now)}`);
  } else {
    console.log('Window:    Not learned yet (no rate-limit headers seen)');
  }

  // The daily budget, counted from the points malachite itself spent.
  if (Array.isArray(data.spent)) {
    const since = now - DAILY_WINDOW_SECONDS;
    const live = data.spent.filter(([at]) => at > since);
    const spent = Math.max(0, live.reduce((sum, [, points]) => sum + points, 0));
    const allowance = Math.floor(DAILY_POINTS * (1 - DAILY_RESERVE));
    const left = Math.max(0, allowance - spent);
    lowestDailyLeft = lowestDailyLeft === null ? left / allowance : Math.min(lowestDailyLeft, left / allowance);
    console.log(`Daily:     ${spent.toLocaleString()} of ${allowance.toLocaleString()} points spent in the last 24h`);
    console.log(`           [${bar(spent / allowance)}] ${percent(spent / allowance)} of malachite's share`);
    console.log(`           (${percent(DAILY_RESERVE)} of the ${DAILY_POINTS.toLocaleString()}-point budget is left for other apps)`);
    if (left === 0 && live.length > 0) {
      const oldest = Math.min(...live.map(([at]) => at));
      console.log(`           Points start coming back in ${duration(oldest + DAILY_WINDOW_SECONDS - now)}`);
    }
  } else {
    console.log('Daily:     Not tracked by this version of malachite');
  }

  const mtime = fs.statSync(file).mtimeMs / 1000;
  console.log(`Updated:   ${duration(now - mtime)} ago\n`);
}

console.log('📦 Import Status');
console.log('─────────────────────────────────────────────');

if (importFiles.length === 0) {
  console.log('Status: No saved imports\n');
}

for (const file of importFiles) {
  const data = readJson(file);
  if (!data) continue;
  const { mode, inputFile, totalRecords, processedRecords, successfulRecords, failedRecords, completed, startedAt, lastUpdatedAt } = data;
  console.log(`Import:    ${mode ?? 'unknown'}${inputFile ? ` — ${inputFile}` : ''}`);
  console.log(`Status:    ${completed ? '✅ Completed' : '⏸  Unfinished (resume with the same command)'}`);
  if (totalRecords) {
    const done = processedRecords ?? 0;
    console.log(`Progress:  ${done.toLocaleString()} of ${totalRecords.toLocaleString()} records`);
    console.log(`           [${bar(done / totalRecords)}] ${percent(done / totalRecords)}`);
  }
  console.log(`Written:   ${(successfulRecords ?? 0).toLocaleString()}${failedRecords ? `, failed: ${failedRecords.toLocaleString()}` : ''}`);
  if (startedAt) console.log(`Started:   ${new Date(startedAt).toLocaleString()}`);
  if (lastUpdatedAt) console.log(`Updated:   ${new Date(lastUpdatedAt).toLocaleString()}`);
  console.log('');
}

console.log('⚙️  Configuration');
console.log('─────────────────────────────────────────────');
console.log(`State Directory: ${malachiteDir}`);
console.log(`Rate limit:      ${rateLimitFiles.length} file(s)`);
console.log(`Saved imports:   ${importFiles.length} file(s)`);

console.log('\n═══════════════════════════════════════════════\n');

if (lowestDailyLeft !== null) {
  console.log('💡 Recommendations:');
  console.log('─────────────────────────────────────────────');
  if (lowestDailyLeft === 0) {
    console.log('• Daily share used up: malachite will wait until points come back');
  } else if (lowestDailyLeft < 0.25) {
    console.log('• Less than 25% of the daily share left: a large import will pause');
  } else {
    console.log('• ✅ Daily share available');
  }
  console.log('• Run with --dry-run first to preview');
  console.log('');
}

process.exit(0);
