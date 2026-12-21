<script lang="ts">
	import { onMount } from 'svelte';
	import { inspectArchive, type ArchiveSummary, type ByteStore } from '../library/store.ts';

	let {
		store,
		onchange
	}: { store: ByteStore; onchange: (library: ArchiveSummary | undefined) => void } = $props();

	let summary = $state<ArchiveSummary | undefined>();
	let message = $state<{ kind: 'error' | 'info'; text: string } | undefined>();
	let busy = $state(false);

	function adopt(next: ArchiveSummary | undefined) {
		summary = next;
		onchange(next);
	}

	onMount(async () => {
		try {
			const bytes = await store.load();
			if (!bytes) return;
			const found = inspectArchive(bytes);
			if (found.ok) adopt(found.value);
		} catch {
			message = { kind: 'info', text: 'This browser would not let the editor look for a saved face library.' };
		}
	});

	async function pick(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		busy = true;
		message = undefined;
		try {
			const bytes = new Uint8Array(await file.arrayBuffer());
			const found = inspectArchive(bytes);
			if (!found.ok) {
				message = { kind: 'error', text: `That doesn’t look like a face library: ${found.error}` };
				return;
			}
			adopt(found.value);
			try {
				await store.save(bytes);
				message = { kind: 'info', text: 'Loaded and kept in this browser, so you won’t be asked again.' };
			} catch {
				message = { kind: 'info', text: 'Loaded for this visit only: this browser would not keep the file.' };
			}
		} finally {
			busy = false;
		}
	}

	async function forget() {
		adopt(undefined);
		try {
			await store.clear();
			message = { kind: 'info', text: 'Removed from this browser.' };
		} catch {
			message = { kind: 'error', text: 'Could not remove the saved file; clear this site’s data in your browser settings.' };
		}
	}
</script>

<section class="library" aria-labelledby="library-title">
	<h2 id="library-title">Face library</h2>
	{#if summary}
		<p>
			Loaded: {(summary.size / 1e6).toFixed(1)} MB, {summary.textures} textures and {summary.shapes} shapes.
		</p>
		<button type="button" class="btn" onclick={forget}>Remove from this browser</button>
	{:else}
		<p>
			To see the real eyes, eyebrows, noses and mouths in the style pickers, load the <code>FFLResHigh.dat</code> from your own Wii U console.
			It stays in this browser: it is never uploaded to a server or saved to your PDS.
		</p>
		<label class="btn">
			{busy ? 'Reading…' : 'Choose FFLResHigh.dat'}
			<input type="file" accept=".dat" onchange={pick} disabled={busy} hidden />
		</label>
	{/if}
	{#if message}
		<p class="message {message.kind}" role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</p>
	{/if}
</section>

<style>
	.library {
		display: grid;
		gap: 0.5rem;
		padding: 0.9rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 1rem;
	}
	h2 {
		font-size: 1.1rem;
		font-weight: 600;
		margin: 0;
	}
	p {
		margin: 0;
		color: var(--text-muted);
		font-size: 0.85rem;
		line-height: 1.5;
	}
	.message.error {
		color: var(--danger, #e66);
	}
	.btn {
		justify-self: start;
		background: var(--surface-2);
		color: var(--text);
		border: 1px solid var(--border);
		border-radius: 0.5rem;
		padding: 0.45rem 0.8rem;
		cursor: pointer;
		font: inherit;
	}
	.btn:focus-within,
	.btn:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
</style>
