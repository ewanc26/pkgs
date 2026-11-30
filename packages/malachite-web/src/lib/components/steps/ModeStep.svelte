<script lang="ts">
  import { MODES } from '#lib/modes.js';
  import type { ImportMode } from '#lib/types.js';

  let {
    onselect,
  }: {
    onselect: (mode: ImportMode) => void;
  } = $props();
</script>

<section class="card-section">
  <h2 class="section-title">What would you like to do?</h2>
  <div class="mode-grid">
    {#each MODES as m}
      <button class="mode-card" onclick={() => onselect(m.id)}>
        <span class="mode-icon"><m.icon size={20} /></span>
        <span class="mode-title">{m.title}</span>
        <span class="mode-desc">{m.description}</span>
      </button>
    {/each}
  </div>
</section>

<style>
  .mode-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: 0.85rem;
    margin-bottom: 1.5rem;
  }

  .mode-card {
    position: relative;
    background: linear-gradient(180deg, var(--surface-2), var(--surface));
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 1.3rem 1.15rem 1.2rem;
    cursor: pointer;
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    transition:
      border-color 0.2s,
      transform 0.2s cubic-bezier(0.16, 1, 0.3, 1),
      box-shadow 0.2s;
  }

  .mode-card:hover {
    border-color: color-mix(in srgb, var(--accent) 60%, transparent);
    transform: translateY(-2px);
    box-shadow: 0 18px 36px -22px color-mix(in srgb, var(--accent) 50%, transparent);
  }

  .mode-icon {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    margin-bottom: 0.35rem;
    border-radius: 10px;
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, var(--surface-2));
    border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
  }

  .mode-title { font-size: 0.95rem; font-weight: 600; letter-spacing: -0.01em; color: var(--text); }
  .mode-desc  { font-size: 0.78rem; color: var(--muted); line-height: 1.5; }

  /* Nine modes: two columns on narrow screens, where an odd count would leave
     the last card alone. The final card spans both columns there. Wider screens
     use three columns, which divides nine evenly. */
  @media (max-width: 767px) {
    .mode-grid { grid-template-columns: 1fr 1fr; }
    .mode-card:last-child:nth-child(odd) { grid-column: 1 / -1; }
  }

  @media (min-width: 768px) {
    .mode-grid { grid-template-columns: repeat(3, 1fr); }
  }
</style>
