<script lang="ts">
	/** How far a run has got, with an estimate of the time left once there is enough to go on. */
	let {
		done,
		total,
		unit = 'records',
		detail,
		estimate = true
	}: {
		done: number;
		total: number;
		unit?: string;
		/** Extra text after the count, e.g. "batch 3 · 200 per batch". */
		detail?: string;
		/** Show the time left, worked out from the pace so far. */
		estimate?: boolean;
	} = $props();

	const pct = $derived(total > 0 ? Math.min(100, (done / total) * 100) : 0);

	// Pace is measured from the first update this component sees.
	let startedAt = 0;
	let startedDone = 0;
	let now = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});
	$effect(() => {
		if (startedAt === 0 || done < startedDone) {
			startedAt = Date.now();
			startedDone = done;
		}
	});

	const remaining = $derived.by(() => {
		if (!estimate || startedAt === 0 || done >= total) return null;
		const seconds = (now - startedAt) / 1000;
		const rate = (done - startedDone) / seconds;
		if (seconds < 5 || rate <= 0) return null;
		const left = Math.round((total - done) / rate);
		const d = Math.floor(left / 86400);
		const h = Math.floor((left % 86400) / 3600);
		const m = Math.floor((left % 3600) / 60);
		if (d > 0) return `${d}d ${h}h`;
		if (h > 0) return `${h}h ${m}m`;
		if (m > 0) return `${m}m`;
		return `${left}s`;
	});
</script>

<div
	class="run-progress"
	role="progressbar"
	aria-valuemin={0}
	aria-valuemax={total}
	aria-valuenow={done}
	aria-label={`${done} of ${total} ${unit}`}
>
	<div class="run-progress-bar" style:width={`${pct}%`}></div>
</div>
<p class="run-progress-text">
	{done.toLocaleString()} / {total.toLocaleString()} {unit}{#if detail}&nbsp;· {detail}{/if}{#if remaining}&nbsp;· about {remaining} left{/if}
</p>

<style>
	.run-progress {
		height: 3px;
		background: var(--surface-2);
		border-radius: 2px;
		overflow: hidden;
		margin: 1rem 0 0.4rem;
	}
	.run-progress-bar {
		height: 100%;
		background: var(--accent);
		border-radius: 2px;
		transition: width 0.3s ease;
		box-shadow: 0 0 8px var(--accent);
	}
	.run-progress-text {
		font-size: 0.75rem;
		color: var(--muted);
		font-family: 'JetBrains Mono', monospace;
		margin: 0 0 0.75rem;
	}
</style>
