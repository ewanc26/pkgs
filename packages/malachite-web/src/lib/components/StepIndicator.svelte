<script lang="ts">
  import { scale } from 'svelte/transition';
  import { backOut } from 'svelte/easing';
  import { Check } from '@lucide/svelte';

  let {
    step,
    stepLabels,
  }: {
    step: number;
    stepLabels: string[];
  } = $props();
</script>

<nav class="steps" aria-label="Progress">
  {#each stepLabels as label, i}
    <div class="step-item" class:done={i < step} class:active={i === step}>
      <span class="step-dot">
        {#key i < step}
          <span
            class="dot-inner"
            in:scale={{ duration: 250, start: 0.4, easing: backOut }}
          >
            {#if i < step}<Check size={12} strokeWidth={3} />{:else}{i + 1}{/if}
          </span>
        {/key}
      </span>
      <span class="step-label">{label}</span>
    </div>
    {#if i < stepLabels.length - 1}
      <div class="step-line" class:done={i < step}></div>
    {/if}
  {/each}
</nav>

<style>
  /* A segmented progress track: pills for each step, joined by a rail. */
  .steps {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0;
    margin: 0 auto 2.25rem;
    padding: 0.5rem 0.75rem;
    max-width: 40rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: color-mix(in srgb, var(--surface) 80%, transparent);
  }

  .step-item {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-shrink: 0;
    padding: 0.25rem 0.4rem;
  }

  .step-dot {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.7rem;
    font-family: 'JetBrains Mono', monospace;
    font-weight: 500;
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--muted);
    transition: all 0.2s;
    overflow: hidden;
  }

  .dot-inner {
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .step-item.done .step-dot  { background: var(--accent); border-color: var(--accent); color: var(--bg); }
  .step-item.active .step-dot { border-color: var(--accent); color: var(--accent); box-shadow: 0 0 0 4px var(--accent-glow); }

  .step-label {
    font-size: 0.68rem;
    color: var(--muted);
    text-transform: uppercase;
    font-family: 'JetBrains Mono', monospace;
    letter-spacing: 0.1em;
    white-space: nowrap;
  }

  .step-item.active .step-label { color: var(--text); }
  .step-item.done .step-label { color: var(--accent); }

  .step-line {
    flex: 1;
    height: 1px;
    background: var(--border);
    margin: 0 0.35rem;
    min-width: 12px;
    transition: background 0.2s;
  }

  .step-line.done { background: var(--accent); }

  @media (max-width: 480px) {
    .steps { padding: 0.4rem 0.5rem; }
    .step-label { display: none; }
  }
</style>
