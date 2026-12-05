<script lang="ts">
  import { OfferingPicker } from '@ewanc26/landing-ui';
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
  <OfferingPicker offerings={MODES} {onselect} />
</section>
