/**
 * CLI for @ewanc26/opal: convert a microblog export to Bluesky posts, and
 * optionally publish them. Flags, help, prompts, sign-in and progress are the
 * same as every croft.click CLI (`@ewanc26/tui`); only the options differ.
 */

import { resolve } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { runAccountCommand, signIn } from '@ewanc26/tui/accounts';
import { CliUsageError, packageVersion, runCli, standardOptions, type CliSpec, type CliValues } from '@ewanc26/tui/cli';
import { log } from '@ewanc26/tui/log';
import { interruptHandler, reportProgress, trackCancellation } from '@ewanc26/tui/progress';
import { reportCancelled, reportFailure, reportOutcome, reportResume } from '@ewanc26/tui/status';
import { confirm, isNonInteractive } from '@ewanc26/tui/prompt';
import { startTui } from '@ewanc26/tui/session';
import { oauth } from './auth.js';
import { convertData, parseTwitterArchive } from './convert.js';
import { PLATFORMS } from './offerings.js';
import { findPublishedPosts, logToolkitUse, publishRecords } from './publisher.js';
import { restartArgv, selfCommand } from './restart.js';
import type { Platform } from './types.js';
import { runWizard } from './wizard.js';

export const spec: CliSpec = {
  name: 'opal',
  tui: 'Opal',
  summary: 'Convert microblog posts to Bluesky posts',
  usage: ['--source <platform> -i <path> [options]', '--source <platform> -i <path> --publish [--handle <handle>]'],
  options: [
    {
      name: 'source', short: 's', type: 'string', value: 'platform',
      description: `Where the export is from: ${PLATFORMS.map((p) => p.value).join(', ')}`,
    },
    standardOptions.input('The export file'),
    standardOptions.output('Also write the converted posts as JSON'),
    { name: 'publish', type: 'boolean', description: 'Publish the posts to Bluesky' },
    standardOptions.dryRun('Show what would be published without publishing'),
    standardOptions.yes('Publish without asking first'),
  ],
  signIn: true,
  examples: [
    { note: 'Convert a Twitter archive to JSON', command: 'opal --source twitter -i tweets.js -o posts.json' },
    { note: 'Sign in once (opens your browser)', command: 'opal --login --handle alice.bsky.social' },
    { note: 'Publish a Mastodon outbox', command: 'opal --source mastodon -i outbox.json --publish' },
  ],
  notes: [
    `Platforms: ${PLATFORMS.map((p) => `${p.value} (${p.hint})`).join('; ')}.`,
    'Run opal with no arguments in a terminal to be asked for everything.',
  ],
};

const str = (values: CliValues, name: string) => (typeof values[name] === 'string' ? (values[name] as string) : undefined);

async function main({ values }: { values: CliValues }): Promise<void> {
  if (await runAccountCommand(oauth, spec.name, values)) return;

  await startTui({ onInterrupt: interruptHandler });
  let source = str(values, 'source');
  let input = str(values, 'input');
  let output = str(values, 'output');
  let publish = values.publish === true;
  let dryRun = values['dry-run'] === true;
  let yes = values.yes === true;

  // Nothing to go on and a person at the terminal: ask.
  if (!source && !input && !isNonInteractive()) {
    const answers = await runWizard();
    ({ source, input, output, publish } = answers);
    dryRun = answers.preview;
    yes = false;
  }

  if (!source || !input) throw new CliUsageError('--source and --input are required.');
  if (!PLATFORMS.some((p) => p.value === source)) {
    throw new CliUsageError(`Unknown source "${source}". Choose one of: ${PLATFORMS.map((p) => p.value).join(', ')}.`);
  }
  const platform = source as Platform;
  const inputPath = resolve(input);

  log.section(`Converting ${PLATFORMS.find((p) => p.value === platform)!.label} export`);
  log.keyValue('Input', inputPath);
  const raw = await readFile(inputPath, 'utf-8');
  const result = convertData(platform, platform === 'twitter' ? parseTwitterArchive(raw) : JSON.parse(raw));
  log.keyValue('Posts', result.posts.length);
  log.keyValue('Skipped', result.skipped);
  if (result.errors.length > 0) {
    log.keyValue('Errors', result.errors.length);
    for (const error of result.errors.slice(0, 5)) log.warn(error);
    if (result.errors.length > 5) log.info(`  …and ${result.errors.length - 5} more`);
  }
  if (output) {
    await writeFile(resolve(output), JSON.stringify(result, null, 2));
    log.success(`Wrote ${resolve(output)}`);
  }

  if (!publish) return;
  if (result.posts.length === 0) return log.info('No posts to publish.');

  // A preview sends nothing, so it needs no sign-in.
  const account = dryRun ? null : await signIn(oauth, spec.name, str(values, 'handle'));
  if (account && !yes && !isNonInteractive()) {
    const name = account.handle ?? account.did;
    if (!(await confirm(`Publish ${result.posts.length} post(s) to Bluesky as ${name}?`, false, '--yes'))) {
      return log.info('Nothing was published.');
    }
  }

  // A real publish, resumed after a restart, skips posts already in the account.
  let alreadyPublished = new Map<string, { uri: string; cid: string }>();
  if (account && !dryRun) {
    alreadyPublished = await findPublishedPosts(account.client, account.did as `did:${string}:${string}`, result.posts);
    if (alreadyPublished.size > 0) log.info(`${alreadyPublished.size} post(s) are already published; skipping them.`);
    // If the terminal restarts mid-publish, this brings the same publish back.
    reportResume(restartArgv(process.argv.slice(2), selfCommand(process.argv[1], process.execPath)));
  }

  log.section(dryRun ? 'Preview' : 'Publishing');
  const cancellation = trackCancellation();
  const progress = reportProgress('Publishing', cancellation.isCancelled);
  try {
    const outcome = await publishRecords(account?.client ?? (null as never), result.posts, dryRun, {
      alreadyPublished,
      onProgress: (p) => {
        progress.update(p.recordsProcessed, p.totalRecords);
        if (p.waiting) progress.onWait(p.waiting);
      },
      onLog: (level, message) => {
        if (level === 'progress') return;
        if (level === 'success') log.success(message);
        else if (level === 'warn') log.warn(message);
        else if (level === 'error') log.error(message);
        else log.info(message);
      },
      isCancelled: cancellation.isCancelled,
      retryNow: progress.retryNow,
    });
    progress.finish();
    if (dryRun) log.success(`Preview only: ${outcome.successCount} post(s) would be published.`);
    else log.success(`Published ${outcome.successCount} post(s).`);
    if (outcome.errorCount > 0) log.warn(`${outcome.errorCount} post(s) failed.`);
    if (outcome.cancelled) log.warn('Stopped before every post was published.');
    if (outcome.cancelled) reportCancelled(`Stopped after ${outcome.successCount} post(s)`);
    else if (outcome.errorCount > 0) reportFailure(`${outcome.errorCount} post(s) failed`);
    else reportOutcome(dryRun ? `Preview: ${outcome.successCount} post(s)` : `Published ${outcome.successCount} post(s)`);
    if (account && !dryRun && !outcome.cancelled && outcome.successCount > 0) {
      await logToolkitUse(account.client, outcome.successCount).catch((err: Error) =>
        log.warn(`Failed to log toolkit usage: ${err.message}`),
      );
    }
  } finally {
    progress.finish();
    cancellation.dispose();
  }
}

export function runCLI(argv: string[] = process.argv.slice(2)): Promise<void> {
  return runCli({ ...spec, version: packageVersion(import.meta.url) }, main, argv);
}
