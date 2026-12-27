<script lang="ts">
  import { ArrowRight } from '@lucide/svelte';
  import { OutcomePicker, StepCard } from '@ewanc26/landing-ui';
  import type { ImportMode } from '#lib/types.js';

  let {
    mode,
    dryRun       = $bindable(false),
    reverseOrder = $bindable(false),
    fresh        = $bindable(false),
    enrichFromMusicBrainz = $bindable(false),
    dangerZone = $bindable(false),
    stopAtMargin = $bindable(false),
    rocksky = $bindable(false),
    songsOnly = $bindable(false),
    onstartimport,
    onback,
  }: {
    mode: ImportMode | null;
    dryRun: boolean;
    reverseOrder: boolean;
    fresh: boolean;
    enrichFromMusicBrainz: boolean;
    dangerZone: boolean;
    stopAtMargin: boolean;
    rocksky: boolean;
    songsOnly: boolean;
    onstartimport: () => void;
    onback: () => void;
  } = $props();

  // Imports ask the same preview-or-publish question as every tool; the
  // maintenance modes change existing records, so they keep a dry-run switch.
  const imports = $derived(mode !== 'deduplicate' && mode !== 'polish' && mode !== 'cleanup');
</script>

<StepCard
  eyebrow="Options"
  title={mode === 'deduplicate' ? 'Deduplication options' : mode === 'polish' ? 'Polish options' : mode === 'cleanup' ? 'Cleanup options' : 'Import options'}
  {onback}
>

  {#if mode === 'polish'}
    <div class="alert alert-info polish-note">
      Polish migrates legacy <code>fm.teal.alpha.feed.play</code> scrobbles into the production
      <code>fm.teal.feed.play</code> collection, then removes the legacy copies. No files needed.
    </div>
  {:else if mode === 'cleanup'}
    <div class="alert alert-info polish-note">
      Cleanup rewrites <code>fm.teal.feed.play</code> records whose artist still carries YouTube's
      <code> - Topic</code> channel suffix, keeping each record's key. Your originals are downloaded
      before anything is rewritten. No files needed.
    </div>
  {/if}

  {#if imports}
    <div class="outcome">
      <OutcomePicker
        target="Teal"
        file={false}
        bind:value={() => (dryRun ? 'preview' : 'publish'), (v) => (dryRun = v === 'preview')}
      />
    </div>
  {/if}

  <div class="options">
    {#if !imports}
    <div class="option-row">
      <div class="option-info">
        <span class="option-name">Dry run</span>
        <span class="option-desc">{mode === 'deduplicate' ? 'Preview duplicates that would be removed without making changes' : mode === 'polish' ? 'Preview the migration without making changes' : mode === 'cleanup' ? 'Preview the artist names that would be fixed without changing anything' : 'Preview what would be imported without making changes'}</span>
      </div>
      <button
        class="toggle"
        class:on={dryRun}
        onclick={() => (dryRun = !dryRun)}
        type="button"
        aria-label="Toggle dry run"
        aria-pressed={dryRun}
      >
        <span class="toggle-thumb"></span>
      </button>
    </div>
    {/if}

    {#if mode !== 'cleanup'}
    <div class="option-row">
      <div class="option-info">
        <span class="option-name">{mode === 'deduplicate' ? 'Include Rocksky scrobbles' : 'Cross-post to Rocksky'}</span>
        <span class="option-desc">
          {#if mode === 'deduplicate'}
            Also remove duplicate <code>app.rocksky.scrobble</code> records
          {:else}
            {mode === 'polish' ? 'Also write a Rocksky scrobble for each teal play Rocksky is missing.' : 'Also write each play as a Rocksky scrobble, skipping plays Rocksky already has.'}
            Leave this off if Rocksky's Teal.fm mirror is on, since it already copies new plays.
          {/if}
        </span>
      </div>
      <button
        class="toggle"
        class:on={rocksky}
        onclick={() => (rocksky = !rocksky)}
        type="button"
        aria-label="Toggle Rocksky"
        aria-pressed={rocksky}
      >
        <span class="toggle-thumb"></span>
      </button>
    </div>
    {/if}

    {#if imports}
      {#if mode === 'youtube' || mode === 'combined'}
        <div class="option-row">
          <div class="option-info">
            <span class="option-name">Songs only</span>
            <span class="option-desc">
              Keep only songs from YouTube's auto-generated <code>"- Topic"</code> channels. Drops
              podcasts and other videos, but also music artists uploaded to their own channel.
            </span>
          </div>
          <button
            class="toggle"
            class:on={songsOnly}
            onclick={() => (songsOnly = !songsOnly)}
            type="button"
            aria-label="Toggle songs only"
            aria-pressed={songsOnly}
          >
            <span class="toggle-thumb"></span>
          </button>
        </div>
      {/if}

      <div class="option-row">
        <div class="option-info">
          <span class="option-name">Reverse order</span>
          <span class="option-desc">Process newest records first (default: oldest first)</span>
        </div>
        <button
          class="toggle"
          class:on={reverseOrder}
          onclick={() => (reverseOrder = !reverseOrder)}
          type="button"
          aria-label="Toggle reverse order"
          aria-pressed={reverseOrder}
        >
          <span class="toggle-thumb"></span>
        </button>
      </div>

      <div class="option-row">
        <div class="option-info">
          <span class="option-name">Stop instead of waiting</span>
          <span class="option-desc">
            Stop before using the share of your write quota that is held back, or when the PDS is refusing
            writes. Run the import again after the limit resets to carry on.
          </span>
        </div>
        <button
          class="toggle"
          class:on={stopAtMargin}
          onclick={() => (stopAtMargin = !stopAtMargin)}
          type="button"
          aria-label="Toggle stop instead of waiting"
          aria-pressed={stopAtMargin}
        >
          <span class="toggle-thumb"></span>
        </button>
      </div>

      <div class="danger-zone">
        <div class="danger-heading">Danger Zone</div>
        <div class="option-row danger-row">
          <div class="option-info">
            <span class="option-name">Use all observed quota</span>
            <span class="option-desc">Disables Malachite's 15% safety buffer. This can rate-limit every user on the PDS. Only use this on a PDS you control. The daily budget of 35,000 points still applies.</span>
          </div>
          <button
            class="toggle danger-toggle"
            class:on={dangerZone}
            onclick={() => (dangerZone = !dangerZone)}
            type="button"
            aria-label="Toggle Danger Zone"
            aria-pressed={dangerZone}
          >
            <span class="toggle-thumb"></span>
          </button>
        </div>
        {#if dangerZone}
          <div class="danger-warning">Warning: the PDS still enforces its limit, but this may exhaust shared quota and affect other users.</div>
        {/if}
      </div>

      <div class="option-row">
        <div class="option-info">
          <span class="option-name">Look up missing artists</span>
          <span class="option-desc">
            Resolve Apple Music gaps against Apple's catalogue first, then use MusicBrainz for anything still unresolved.
            Existing Teal records are skipped before lookup, and Apple rows without a verified artist are never published.
          </span>
        </div>
        <button
          class="toggle"
          class:on={enrichFromMusicBrainz}
          onclick={() => (enrichFromMusicBrainz = !enrichFromMusicBrainz)}
          type="button"
          aria-label="Toggle artist lookup"
          aria-pressed={enrichFromMusicBrainz}
        >
          <span class="toggle-thumb"></span>
        </button>
      </div>

      <div class="option-row">
        <div class="option-info">
          <span class="option-name">Fresh start</span>
          <span class="option-desc">Re-fetch existing records instead of using the session cache</span>
        </div>
        <button
          class="toggle"
          class:on={fresh}
          onclick={() => (fresh = !fresh)}
          type="button"
          aria-label="Toggle fresh start"
          aria-pressed={fresh}
        >
          <span class="toggle-thumb"></span>
        </button>
      </div>

    {/if}
  </div>

  {#if dryRun && !imports}
    <div class="alert alert-info">Dry run enabled — no records will be written to Teal.</div>
  {/if}

  <button class="btn-primary inline-flex items-center gap-1" onclick={onstartimport}>
    {#if mode === 'deduplicate'}
      {dryRun ? 'Preview duplicates' : 'Start deduplication'}
    {:else if mode === 'polish'}
      {dryRun ? 'Preview polish' : 'Start polish'}
    {:else if mode === 'cleanup'}
      {dryRun ? 'Preview cleanup' : 'Start cleanup'}
    {:else}
      {dryRun ? 'Preview import' : 'Start import'}
    {/if}
    <ArrowRight size={13} />
  </button>
</StepCard>

<style>
  .outcome { margin-bottom: 1.5rem; }

  .options {
    display: flex;
    flex-direction: column;
    margin-bottom: 1.25rem;
  }

  .option-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.875rem 0;
    border-bottom: 1px solid var(--border);
  }

  .option-row:last-child { border-bottom: none; }

  .option-info  { flex: 1; }
  .option-name  { font-size: 0.875rem; color: var(--text); display: block; }
  .option-desc  { font-size: 0.75rem; color: var(--muted); display: block; margin-top: 0.15rem; }

  .toggle {
    width: 40px;
    height: 22px;
    border-radius: 11px;
    background: var(--surface-2);
    border: 1.5px solid var(--border);
    cursor: pointer;
    position: relative;
    flex-shrink: 0;
    transition: background 0.2s, border-color 0.2s;
  }

  .toggle.on { background: var(--accent); border-color: var(--accent); }

  .toggle-thumb {
    position: absolute;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--muted);
    top: 2px;
    left: 2px;
    transition: transform 0.2s, background 0.2s;
  }

  .toggle.on { background: var(--accent); border-color: var(--accent); }
  .toggle.on .toggle-thumb { transform: translateX(18px); background: var(--bg); }
  .toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

  .polish-note { margin-bottom: 0.5rem; }
  .danger-zone {
    margin-top: 1rem;
    padding: 0 1rem;
    border: 1px solid color-mix(in srgb, var(--warn) 30%, var(--border));
    border-radius: 14px;
    background: linear-gradient(180deg, var(--surface-2), var(--surface));
  }
  .danger-heading {
    padding-top: 0.85rem;
    color: var(--warn);
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.68rem;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    font-weight: 500;
  }
  .danger-row { border-bottom: none; }
  .danger-toggle.on { background: var(--warn); border-color: var(--warn); }
  .danger-warning { padding: 0 0 0.75rem; color: var(--warn); font-size: 0.75rem; line-height: 1.4; }
  .polish-note code {
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.78em;
    color: var(--accent);
  }
</style>
