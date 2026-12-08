/**
 * Readable progress for MusicBrainz lookups.
 *
 * Every lookup step can take minutes to hours at one request per second, and
 * longer while MusicBrainz is struggling, so each step says what it is about
 * to do and how many requests that takes, logs progress at least once a
 * minute with an estimate of the time left, and explains failures and retries
 * as they happen instead of going quiet.
 */

import type {
  AppleCatalogProgress,
  ArtistLookupEvent,
  MusicBrainzAttemptFailure,
  RecordingLookupEvent,
  RecordingReleasesEvent,
  ReleaseTitleEvent,
} from '@ewanc26/croft-click-core';
import { formatDuration } from './helpers.js';
import { log } from './logger.js';
import { percentOf, reportWorking } from '@ewanc26/tui/status';
import { formatLocaleNumber as n } from './platform.js';

type Event = ArtistLookupEvent | RecordingLookupEvent | ReleaseTitleEvent | RecordingReleasesEvent;

/** Log a progress line at least this often, even when few items moved. */
const PROGRESS_INTERVAL_MS = 60_000;
const PROGRESS_EVERY_ITEMS = 200;
/** Repeated failures of the same kind are summarised this often. */
const FAILURE_INTERVAL_MS = 30_000;

const STEPS: Record<Event['stage'], { title: string; unit: string; progress: string }> = {
  ids: {
    title: 'Artist IDs (step 1/4)',
    unit: 'artist ID(s) already attached to records',
    progress: 'artist ID(s) looked up in batches',
  },
  names: {
    title: 'Artist names (step 2/4)',
    unit: 'artist name(s) not settled by their ID, searched by name and alias',
    progress: 'artist name(s) looked up in batches',
  },
  parts: {
    title: 'Collaboration credits (step 3/4)',
    unit: 'name(s) split from credits like "A & B" that did not match as a whole',
    progress: 'artist credit part(s) looked up in batches',
  },
  resolve: {
    title: 'Artist spellings (step 4/4)',
    unit: 'artist spelling(s)',
    progress: 'artist spelling(s) checked',
  },
  recordings: {
    title: 'Recordings, batched',
    unit: 'title + artist pair(s)',
    progress: 'recording(s) looked up in batches',
  },
  'recording-pass': {
    title: 'Recordings, one by one',
    unit: 'record(s)',
    progress: 'record(s) looked up',
  },
  'recording-releases': {
    title: 'Albums of songs heard mid-album',
    unit: 'recording ID(s) whose releases are checked for the album being played',
    progress: 'recording ID(s) looked up in batches',
  },
  'release-titles': {
    title: 'Album titles',
    unit: 'release ID(s) whose MusicBrainz title is compared with the album name',
    progress: 'release ID(s) looked up in batches',
  },
};

const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;

export interface MusicBrainzReporter {
  onEvent: (event: Event) => void;
  onAttemptFailed: (failure: MusicBrainzAttemptFailure) => void;
  /** Apple's catalogue search, which `--enrich` asks before MusicBrainz. */
  onAppleCatalog: (progress: AppleCatalogProgress) => void;
}

export function createMusicBrainzReporter(): MusicBrainzReporter {
  let started = 0;
  let planned = 0;
  let lastLoggedAt = 0;
  let lastLoggedItems = 0;
  let failedBatches = 0;
  let lastBatchWarning = 0;
  /** The current step has nothing to do and nothing cached: say nothing. */
  let quiet = false;
  /** Service the current step asks. */
  let service = 'MusicBrainz';

  let attemptFailures = 0;
  let lastAttemptWarning = 0;

  const eta = (event: Extract<Event, { kind: 'progress' }>): string => {
    const elapsed = Date.now() - started;
    let left: number | undefined;
    if ((event.stage === 'resolve' || event.stage === 'recording-pass') && planned < event.total / 2) {
      // Mostly cached: those answers are instant, so the time left follows
      // the requests. (Retries inflate the count, so this is only a guide.)
      if (event.requests > 0 && planned > event.requests) {
        left = (elapsed / event.requests) * (planned - event.requests);
      }
    } else if (event.processed > 0 && event.processed < event.total) {
      left = (elapsed / event.processed) * (event.total - event.processed);
    }
    return left === undefined || left < 1000 ? '' : `, ~${formatDuration(left)} left`;
  };

  const onEvent = (event: Event): void => {
    const step = STEPS[event.stage];
    switch (event.kind) {
      case 'start': {
        started = Date.now();
        service = event.service ?? 'MusicBrainz';
        planned = event.batches;
        lastLoggedAt = started;
        lastLoggedItems = 0;
        failedBatches = 0;
        quiet = event.items === 0 && event.cached === 0;
        if (quiet) return;
        reportWorking(`${service}: ${step.title}`);
        log.info(`${service} · ${step.title}`);
        const oneByOne = event.stage === 'resolve' || event.stage === 'recording-pass';
        if (oneByOne) {
          log.info(
            event.batches === 0
              ? `  ${n(event.items)} ${step.unit}, all answered from the cache or the batches above: no requests needed`
              : `  ${n(event.items)} ${step.unit}: ${n(event.cached)} answered from the cache or the batches above, ` +
                `${n(event.batches)} left to ask ${service} one by one (~${formatDuration(event.batches * 1100)} at best)`
          );
        } else if (event.items === 0) {
          log.info(`  Nothing to search: all ${n(event.cached)} ${step.unit} are cached`);
        } else {
          log.info(
            `  ${n(event.items)} ${step.unit}` +
            (event.cached ? ` (${n(event.cached)} more already cached)` : '') +
            `: ${n(event.batches)} search(es) of up to ${n(event.batchSize)}, ~${formatDuration(event.batches * 1100)} at best`
          );
        }
        return;
      }
      case 'progress': {
        if (quiet) return;
        reportWorking(`${service}: ${step.title} ${n(event.processed)} / ${n(event.total)}`, percentOf(event.processed, event.total));
        const now = Date.now();
        const done = event.processed === event.total;
        // A one-by-one pass with nothing to ask runs in a blink: only its end matters.
        if (!done && planned === 0 && (event.stage === 'resolve' || event.stage === 'recording-pass')) return;
        if (!done && event.processed - lastLoggedItems < PROGRESS_EVERY_ITEMS && now - lastLoggedAt < PROGRESS_INTERVAL_MS) return;
        if (done && event.processed === lastLoggedItems) return;
        lastLoggedAt = now;
        lastLoggedItems = event.processed;
        const found = event.resolved === undefined ? '' : `, ${n(event.resolved)} found on ${service}`;
        const round = event.round > 1 ? ` (retry round ${event.round})` : '';
        log.info(
          `  ${n(event.processed)}/${n(event.total)} ${step.progress}${found}${round}... ` +
          `[${n(event.requests)} request(s), ${formatDuration(now - started)}${eta(event)}]`
        );
        return;
      }
      case 'batch-failed': {
        failedBatches++;
        const now = Date.now();
        if (now - lastBatchWarning < FAILURE_INTERVAL_MS) return;
        lastBatchWarning = now;
        const later = event.round < event.rounds
          ? `retried in round ${event.round + 1}/${event.rounds} once this pass is over`
          : 'no rounds left; skipped this run';
        log.warn(
          `  ${service} gave no answer for a batch of ${n(event.items)} (${event.reason}); ${later}. ` +
          `${n(failedBatches)} failed batch(es) in this step so far.`
        );
        return;
      }
      case 'retry':
        log.warn(
          `  Retrying ${n(event.batches)} failed batch(es) (${n(event.items)} item(s)), ` +
          `round ${event.round}/${event.rounds}, after a ${seconds(event.pauseMs)} pause...`
        );
        lastLoggedAt = Date.now();
        return;
      case 'done': {
        if (quiet) return;
        log.success(
          `${step.title}: done in ${formatDuration(event.elapsedMs)}, ${n(event.requests)} request(s)`
        );
        if (event.failed > 0) {
          log.warn(
            `  ${n(event.failed)} item(s) got no answer because ${service} could not be reached; ` +
            `they are left as they are this run and asked again on the next one.`
          );
        }
        return;
      }
    }
  };

  const onAttemptFailed = (failure: MusicBrainzAttemptFailure): void => {
    attemptFailures++;
    const now = Date.now();
    if (now - lastAttemptWarning < FAILURE_INTERVAL_MS) return;
    lastAttemptWarning = now;
    const next = failure.attempt < failure.maxAttempts
      ? `retrying in ${seconds(failure.retryInMs)}`
      : 'giving up on this request';
    log.warn(
      `  ${failure.service ?? 'MusicBrainz'} is not answering well: ${failure.reason} ` +
      `(attempt ${failure.attempt}/${failure.maxAttempts}, ${next}; ${n(attemptFailures)} failed attempt(s) so far)`
    );
  };

  let appleStarted = 0;
  let appleLoggedAt = 0;
  let appleLoggedItems = 0;
  const onAppleCatalog = (progress: AppleCatalogProgress): void => {
    const now = Date.now();
    if (appleStarted === 0) {
      appleStarted = now;
      appleLoggedAt = now;
      log.info('Apple catalogue (iTunes Search)');
      log.info(
        `  ${n(progress.total)} distinct title(s) among the plays with no artist. In each storefront: ` +
        `title + album first, then the title alone, until one matches; one request every 3 s, cached answers are instant`
      );
    }
    reportWorking(`Apple catalogue: ${n(progress.processed)} / ${n(progress.total)}`, percentOf(progress.processed, progress.total));
    const done = progress.processed === progress.total;
    if (!done && progress.processed - appleLoggedItems < PROGRESS_EVERY_ITEMS && now - appleLoggedAt < PROGRESS_INTERVAL_MS) return;
    appleLoggedAt = now;
    appleLoggedItems = progress.processed;
    const elapsed = now - appleStarted;
    const left = progress.processed > 0 && !done
      ? `, ~${formatDuration((elapsed / progress.processed) * (progress.total - progress.processed))} left`
      : '';
    log.info(
      `  ${n(progress.processed)}/${n(progress.total)} title(s) checked against Apple's catalogue, ` +
      `${n(progress.enriched)} play(s) filled... [${formatDuration(elapsed)}${left}]`
    );
    if (done) log.success(`Apple catalogue: done in ${formatDuration(elapsed)}`);
  };

  return { onEvent, onAttemptFailed, onAppleCatalog };
}
