<script lang="ts">
  import { RunLog, RunProgress, RunSummary, WaitBanner, type QuotaWait } from '@ewanc26/landing-ui';
  import type { ImportMode, LogEntry } from '#lib/types.js';
  import type { PublishProgress } from '#lib/core/import.js';

  let {
    isRunning,
    stopping = false,
    mode,
    dryRun,
    logs,
    progress,
    waiting = null,
    onretry,
    result,
    importError,
    oncancel,
    onreset,
  }: {
    isRunning: boolean;
    stopping?: boolean;
    mode: ImportMode | null;
    dryRun: boolean;
    logs: LogEntry[];
    progress: PublishProgress | null;
    waiting?: QuotaWait | null;
    onretry: () => void;
    result: { success: number; errors: number; cancelled: boolean } | null;
    importError: string | null;
    oncancel: () => void;
    onreset: () => void;
  } = $props();

  const isDedup = $derived(mode === 'deduplicate');
  const isPolish = $derived(mode === 'polish');
  const isCleanup = $derived(mode === 'cleanup');

  // Human-readable verb for the current mode.
  const verb = $derived(
    mode === 'deduplicate' ? 'Deduplicating'
    : mode === 'polish'    ? 'Polishing'
    : mode === 'cleanup'   ? 'Cleaning up'
    : mode === 'sync'      ? 'Syncing'
    : 'Importing'
  );

  let runTitle = $derived(
    result
      ? (result.cancelled ? `${verb} stopped` : `${verb} complete`)
      : stopping
        ? 'Stopping…'
        : isRunning
          ? (dryRun ? 'Previewing…' : `${verb}…`)
          : importError
            ? 'Something went wrong'
            : 'Starting…',
  );

  // What the finished run did, in the mode's own words.
  const n = $derived(result ? result.success.toLocaleString() : '0');
  const doneDetail = $derived(
    isDedup ? `${n} duplicate(s) ${dryRun ? 'would be removed' : 'removed'}.`
    : isPolish ? `${n} legacy scrobble(s) ${dryRun ? 'would be migrated' : 'migrated'}.`
    : isCleanup ? `${n} artist name(s) ${dryRun ? 'would be fixed' : 'fixed'}.`
    : dryRun ? `${n} record(s) would be imported.`
    : `${n} record(s) published successfully.`,
  );
  const stoppedDetail = $derived(
    isDedup ? `${n} duplicate(s) removed before stopping.`
    : isPolish ? `${n} legacy scrobble(s) migrated before stopping.`
    : isCleanup ? `${n} artist name(s) fixed before stopping.`
    : `${n} record(s) published before stopping.`,
  );
</script>

<section class="card-section run-section">
  <div class="run-header">
    <div class="run-heading">
      <p class="eyebrow">Run</p>
      <h2 class="section-title">{runTitle}</h2>
    </div>
    {#if isRunning && !result}
      <button
        class="btn-cancel"
        onclick={oncancel}
        disabled={stopping}
      >{stopping ? 'Stopping…' : 'Stop'}</button>
    {/if}
  </div>

  {#if waiting && isRunning && !result && !stopping}
    <!-- Spent daily points stay spent, so there is nothing to try early. -->
    <WaitBanner {waiting} onretry={waiting.retryable === false ? undefined : onretry} />
  {/if}

  {#if progress && !result}
    <RunProgress
      done={progress.recordsProcessed}
      total={progress.totalRecords}
      detail="batch {progress.batchIndex} · {progress.currentBatchSize} per batch"
      estimate={!waiting}
    />
  {/if}

  <RunLog entries={logs} placeholder={isRunning ? 'Initialising…' : 'Starting…'} />

  {#if importError && !isRunning}
    <RunSummary tone="error" title="Error" {onreset} resetLabel="Start over">{importError}</RunSummary>
  {:else if result}
    {#if result.cancelled}
      <RunSummary tone="warn" title="Stopped" {onreset} resetLabel="Start over">{stoppedDetail}</RunSummary>
    {:else}
      <RunSummary tone="success" title={dryRun ? 'Preview complete' : 'Done'} {onreset} resetLabel="Start over">
        {doneDetail}
        {#if !dryRun && !isDedup && result.errors > 0}&nbsp;{result.errors} failed.{/if}
      </RunSummary>
    {/if}
  {/if}
</section>

<style>

  .run-section { padding: 1.5rem; }

  .run-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1rem;
  }

  .run-heading { min-width: 0; }
  .run-heading .eyebrow { margin-bottom: 0.35rem; }
  .run-header .section-title { margin: 0; }

</style>
