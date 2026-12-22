<script lang="ts">
  import { ArrowRight, Music2, Disc3, Apple, Youtube, Waves } from '@lucide/svelte';
  import { FileDrop, StepCard } from '@ewanc26/landing-ui';
  import { LISTENBRAINZ_ACCEPT, fetchListenBrainzAsFile } from '#lib/core/listenbrainz.js';
  import { fetchLastFmAsFile, type LastFmFetchProgress } from '#lib/core/csv.js';
  import {
    saveLastFmApi,
    loadLastFmApi,
    saveListenBrainzToken,
    loadListenBrainzToken,
    clearListenBrainzToken,
  } from '#lib/core/web-cache.js';

  /** A ListenBrainz export is a .zip of per-month .jsonl files. */
  const LB_EXTENSIONS = ['.zip', '.json', '.jsonl'];
  const isListenBrainzFile = (f: File) =>
    LB_EXTENSIONS.some((ext) => f.name.toLowerCase().endsWith(ext));

  /**
   * Android's file picker filters by MIME type, not extension, and third-party
   * apps (e.g. lastfmstats.com's exporter) often tag a CSV with something other
   * than `text/csv` — `text/plain`, `application/octet-stream`, or nothing at
   * all — which makes it disappear from the picker entirely under a bare
   * `.csv` accept. List every MIME a CSV plausibly shows up as.
   */
  const CSV_ACCEPT = '.csv,text/csv,text/comma-separated-values,text/plain,application/csv,application/vnd.ms-excel,application/octet-stream';
  const isCsvFile = (f: File) => f.name.toLowerCase().endsWith('.csv');
  const isJsonFile = (f: File) => f.name.toLowerCase().endsWith('.json');

  let {
    lastfmFiles  = $bindable<File[]>([]),
    spotifyFiles = $bindable<File[]>([]),
    appleFiles   = $bindable<File[]>([]),
    youtubeFiles = $bindable<File[]>([]),
    listenbrainzFiles = $bindable<File[]>([]),
    needs,
    oncontinue,
    onback,
  }: {
    lastfmFiles:  File[];
    spotifyFiles: File[];
    appleFiles:   File[];
    youtubeFiles: File[];
    listenbrainzFiles: File[];
    needs: { lastfm: boolean; spotify: boolean; apple: boolean; youtube: boolean; listenbrainz: boolean; files: boolean };
    oncontinue: () => void;
    onback: () => void;
  } = $props();

  // ─── Last.fm live fetch ────────────────────────────────────────────────────
  const savedLastFm = loadLastFmApi();
  let lfShowFetch  = $state(false);
  let lfUsername   = $state(savedLastFm?.username ?? '');
  let lfApiKey     = $state(savedLastFm?.apiKey ?? '');
  let lfFetching   = $state(false);
  let lfFetchError = $state<string | null>(null);
  let lfProgress   = $state<LastFmFetchProgress | null>(null);
  let lfAbort: AbortController | null = null;

  async function handleFetchLastFm() {
    if (!lfUsername.trim() || !lfApiKey.trim() || lfFetching) return;
    lfFetching = true;
    lfFetchError = null;
    lfProgress = null;
    lfAbort = new AbortController();
    try {
      const file = await fetchLastFmAsFile(lfUsername, lfApiKey, {
        signal: lfAbort.signal,
        onProgress: (p) => { lfProgress = p; },
      });
      lastfmFiles = [file];
      saveLastFmApi(lfUsername.trim(), lfApiKey.trim());
      lfShowFetch = false;
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        lfFetchError = err?.message ?? 'Failed to fetch scrobbles from Last.fm.';
      }
    } finally {
      lfFetching = false;
      lfAbort = null;
    }
  }

  function handleCancelFetch() {
    lfAbort?.abort();
  }

  // ─── ListenBrainz live fetch ───────────────────────────────────────────────
  // Same shape as the Last.fm fetch above; the classes are shared, so the form looks the same.
  let lbShowFetch  = $state(false);
  let lbToken      = $state(loadListenBrainzToken() ?? '');
  let lbSaved      = $state(loadListenBrainzToken() !== null);
  let lbFetching   = $state(false);
  let lbFetchError = $state<string | null>(null);
  let lbProgress   = $state<{ page: number; fetched: number } | null>(null);
  let lbAbort: AbortController | null = null;

  function handleForgetListenBrainzToken() {
    clearListenBrainzToken();
    lbToken = '';
    lbSaved = false;
  }

  async function handleFetchListenBrainz() {
    if (!lbToken.trim() || lbFetching) return;
    lbFetching = true;
    lbFetchError = null;
    lbProgress = null;
    lbAbort = new AbortController();
    try {
      const file = await fetchListenBrainzAsFile(lbToken, {
        signal: lbAbort.signal,
        onProgress: (p) => { lbProgress = p; },
      });
      listenbrainzFiles = [file];
      saveListenBrainzToken(lbToken.trim());
      lbSaved = true;
      lbShowFetch = false;
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        lbFetchError = err?.message ?? 'Failed to fetch listens from ListenBrainz.';
      }
    } finally {
      lbFetching = false;
      lbAbort = null;
    }
  }

  function handleCancelListenBrainzFetch() {
    lbAbort?.abort();
  }

  let canContinue = $derived(
    (!needs.lastfm || lastfmFiles.length > 0) &&
    (!needs.spotify || spotifyFiles.length > 0) &&
    (!needs.apple || appleFiles.length > 0) &&
    (!needs.youtube || youtubeFiles.length > 0) &&
    (!needs.listenbrainz || listenbrainzFiles.length > 0) &&
    (lastfmFiles.length > 0 || spotifyFiles.length > 0 || appleFiles.length > 0 || youtubeFiles.length > 0 || listenbrainzFiles.length > 0)
  );
</script>

<StepCard eyebrow="Files" title="Upload your exports" {onback}>

  <div class="drop-zones">
    {#if needs.lastfm}
      <FileDrop bind:files={lastfmFiles} label="Last.fm CSV" icon={Music2} accept={CSV_ACCEPT} accepts={isCsvFile} />
    {/if}
    {#if needs.spotify}
      <FileDrop
        bind:files={spotifyFiles}
        label="Spotify JSON"
        hint="Select one or more JSON files"
        icon={Disc3}
        accept=".json"
        multiple
        accepts={isJsonFile}
      />
    {/if}
    {#if needs.apple}
      <FileDrop
        bind:files={appleFiles}
        label="Apple Music CSV"
        hint="Play Activity, plus Daily Tracks for artist names"
        icon={Apple}
        accept={CSV_ACCEPT}
        multiple
        accepts={isCsvFile}
      />
    {/if}
    {#if needs.youtube}
      <FileDrop
        bind:files={youtubeFiles}
        label="YouTube Music JSON"
        hint="Select one or more JSON files"
        icon={Youtube}
        accept=".json"
        multiple
        accepts={isJsonFile}
      />
    {/if}
    {#if needs.listenbrainz}
      <FileDrop
        bind:files={listenbrainzFiles}
        label="ListenBrainz export"
        hint="Drop the .zip, or select the .jsonl files"
        icon={Waves}
        accept={LISTENBRAINZ_ACCEPT}
        multiple
        accepts={isListenBrainzFile}
      />
    {/if}
  </div>

  {#if needs.lastfm && lastfmFiles.length === 0}
    <div class="lastfm-fetch">
      {#if !lfShowFetch}
        <button type="button" class="lastfm-fetch-toggle" onclick={() => (lfShowFetch = true)}>
          Or fetch scrobbles directly from Last.fm →
        </button>
      {:else}
        <div class="lastfm-fetch-form">
          <p class="lastfm-fetch-title">Fetch directly from Last.fm</p>
          <p class="lastfm-fetch-hint">
            Requires a free personal API key from
            <a href="https://www.last.fm/api/account/create" target="_blank" rel="noopener">last.fm/api/account/create</a>.
            It's stored only in this browser and sent directly to Last.fm — never to a Malachite server.
          </p>
          <div class="lastfm-fetch-fields">
            <input
              type="text"
              placeholder="Last.fm username"
              autocomplete="off"
              bind:value={lfUsername}
              disabled={lfFetching}
            />
            <input
              type="password"
              placeholder="Last.fm API key"
              autocomplete="off"
              bind:value={lfApiKey}
              disabled={lfFetching}
            />
          </div>
          {#if lfFetching}
            <div class="lastfm-fetch-progress">
              <span class="spinner"></span>
              <span>
                {#if lfProgress}
                  Fetching page {lfProgress.page} of {lfProgress.totalPages} — {lfProgress.fetched.toLocaleString()} scrobble(s) so far…
                {:else}
                  Fetching…
                {/if}
              </span>
              <button type="button" class="lastfm-fetch-cancel" onclick={handleCancelFetch}>Cancel</button>
            </div>
          {:else}
            <div class="lastfm-fetch-actions">
              <button
                type="button"
                class="btn-secondary"
                onclick={handleFetchLastFm}
                disabled={!lfUsername.trim() || !lfApiKey.trim()}
              >
                Fetch scrobbles
              </button>
              <button type="button" class="lastfm-fetch-cancel" onclick={() => (lfShowFetch = false)}>Cancel</button>
            </div>
          {/if}
          {#if lfFetchError}
            <p class="lastfm-fetch-error">{lfFetchError}</p>
          {/if}
        </div>
      {/if}
    </div>
  {/if}

  {#if needs.listenbrainz && listenbrainzFiles.length === 0}
    <div class="lastfm-fetch">
      {#if !lbShowFetch}
        <button type="button" class="lastfm-fetch-toggle" onclick={() => (lbShowFetch = true)}>
          Or fetch listens directly from ListenBrainz →
        </button>
      {:else}
        <div class="lastfm-fetch-form">
          <p class="lastfm-fetch-title">Fetch directly from ListenBrainz</p>
          <p class="lastfm-fetch-hint">
            Paste your free user token from
            <a href="https://listenbrainz.org/settings/" target="_blank" rel="noopener">listenbrainz.org/settings</a>.
            It's stored only in this browser and sent directly to ListenBrainz — never to a Malachite server.
          </p>
          <div class="lastfm-fetch-fields">
            <input
              type="password"
              placeholder="ListenBrainz user token"
              autocomplete="off"
              bind:value={lbToken}
              disabled={lbFetching}
            />
          </div>
          {#if lbFetching}
            <div class="lastfm-fetch-progress">
              <span class="spinner"></span>
              <span>
                {#if lbProgress}
                  Fetching page {lbProgress.page} — {lbProgress.fetched.toLocaleString()} listen(s) so far…
                {:else}
                  Fetching…
                {/if}
              </span>
              <button type="button" class="lastfm-fetch-cancel" onclick={handleCancelListenBrainzFetch}>Cancel</button>
            </div>
          {:else}
            <div class="lastfm-fetch-actions">
              <button
                type="button"
                class="btn-secondary"
                onclick={handleFetchListenBrainz}
                disabled={!lbToken.trim()}
              >
                Fetch listens
              </button>
              <button type="button" class="lastfm-fetch-cancel" onclick={() => (lbShowFetch = false)}>Cancel</button>
              {#if lbSaved}
                <button
                  type="button"
                  class="lastfm-fetch-cancel"
                  onclick={handleForgetListenBrainzToken}
                  title="Remove the saved ListenBrainz token from this browser"
                >Forget token</button>
              {/if}
            </div>
          {/if}
          {#if lbFetchError}
            <p class="lastfm-fetch-error">{lbFetchError}</p>
          {/if}
        </div>
      {/if}
    </div>
  {/if}

  <div class="how-to">
    {#if needs.lastfm}
      <details>
        <summary>How to export from Last.fm</summary>
        <p>
          Malachite can <button type="button" class="link-btn" onclick={() => (lfShowFetch = true)}>fetch your scrobbles directly</button>
          — no export needed. If you'd rather export a CSV yourself, use
          <a href="https://lastfmstats.com" target="_blank" rel="noopener">lastfmstats.com</a>:
          enter your username, then use its Export button to download your scrobble history as a CSV.
        </p>
      </details>
    {/if}
    {#if needs.spotify}
      <details>
        <summary>How to export from Spotify</summary>
        <p>
          Go to <a href="https://www.spotify.com/account/privacy" target="_blank" rel="noopener">
            spotify.com/account/privacy
          </a>, request "Extended streaming history", and upload all
          <code>Streaming_History_Audio_*.json</code> files.
        </p>
      </details>
    {/if}
    {#if needs.apple}
      <details>
        <summary>How to export from Apple Music</summary>
        <p>
          Go to <a href="https://privacy.apple.com/" target="_blank" rel="noopener">privacy.apple.com</a>,
          request a copy of your data (Apple Media Services), and once ready, open
          <code>Apple_Media_Services/Apple Music Activity/</code> and select <strong>both</strong>:
        </p>
        <p>
          <code>Apple Music Play Activity.csv</code> — the large one, one row per play.
          This is what's actually imported.
        </p>
        <p>
          <code>Apple Music - Play History Daily Tracks.csv</code> — optional but recommended.
          Apple's current exports no longer include artist names in the file above, so this
          one is used to fill them in. Without it your plays still import, just without
          artist names.
        </p>
      </details>
    {/if}
    {#if needs.youtube}
      <details>
        <summary>How to export from YouTube Music</summary>
        <p>
          Go to <a href="https://takeout.google.com/" target="_blank" rel="noopener">takeout.google.com</a>, 
          deselect all and select only "YouTube and YouTube Music", choose "JSON" format, and upload the 
          <code>YouTube and YouTube Music/history/watch-history.json</code> file.
        </p>
      </details>
    {/if}
    {#if needs.listenbrainz}
      <details>
        <summary>How to export from ListenBrainz</summary>
        <p>
          Go to your <a href="https://listenbrainz.org/settings/export/" target="_blank" rel="noopener">
            ListenBrainz export settings
          </a> and use "Download Listens". Upload the .zip exactly as downloaded —
          it contains one .jsonl file per month, and all of them are imported.
          Individual .json or .jsonl files work too.
        </p>
      </details>
    {/if}
  </div>

  <button class="btn-primary inline-flex items-center gap-1" onclick={oncontinue} disabled={!canContinue}>Continue <ArrowRight size={13} /></button>
</StepCard>

<style>
  .drop-zones {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 0.75rem;
    margin: 1rem 0 1.25rem;
  }

  /* ─── Last.fm live fetch ────────────────────────────────────────────────── */
  .lastfm-fetch { margin: -0.5rem 0 1.25rem; }

  .lastfm-fetch-toggle {
    background: none;
    border: none;
    padding: 0;
    font-size: 0.8rem;
    color: var(--muted);
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .lastfm-fetch-toggle:hover { color: var(--accent); }

  .lastfm-fetch-form {
    background: linear-gradient(180deg, var(--surface-2), var(--surface));
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 1.1rem 1.2rem;
  }

  .lastfm-fetch-title { font-size: 0.85rem; font-weight: 500; color: var(--text); margin: 0 0 0.3rem; }
  .lastfm-fetch-hint  { font-size: 0.75rem; color: var(--muted); line-height: 1.5; margin: 0 0 0.75rem; }
  .lastfm-fetch-hint a { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }

  .lastfm-fetch-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 0.5rem;
    margin-bottom: 0.75rem;
  }

  .lastfm-fetch-fields input {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.5rem 0.65rem;
    font-size: 0.825rem;
    color: var(--text);
    transition: border-color 0.15s, box-shadow 0.15s;
  }
  .lastfm-fetch-fields input:focus {
    outline: none;
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--accent-glow);
  }

  .lastfm-fetch-actions { display: flex; align-items: center; gap: 0.75rem; }

  .lastfm-fetch-progress {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    font-size: 0.8rem;
    color: var(--muted);
  }

  .lastfm-fetch-cancel {
    background: none;
    border: none;
    padding: 0;
    font-size: 0.78rem;
    color: var(--muted);
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }
  .lastfm-fetch-cancel:hover { color: var(--text); }

  .lastfm-fetch-error {
    font-size: 0.78rem;
    color: #e5534b;
    margin: 0.6rem 0 0;
  }

  .link-btn {
    background: none;
    border: none;
    padding: 0;
    font: inherit;
    color: var(--accent);
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }
</style>
