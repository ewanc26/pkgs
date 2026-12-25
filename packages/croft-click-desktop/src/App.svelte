<script lang="ts">
	import { onMount } from 'svelte';
	import { invoke, isTauri } from '@tauri-apps/api/core';
	import { LogOut, ShieldCheck } from '@lucide/svelte';
	import ToolPicker from './lib/components/ToolPicker.svelte';
	import MalachiteFlow from './lib/components/MalachiteFlow.svelte';
	import BismuthFlow from './lib/components/BismuthFlow.svelte';
	import GeodeFlow from './lib/components/GeodeFlow.svelte';
	import JasperFlow from './lib/components/JasperFlow.svelte';
	import TourmalineFlow from './lib/components/TourmalineFlow.svelte';
	import ErrorPanel from './lib/components/ErrorPanel.svelte';
	import brand from './lib/assets/brand/croft-click.svg';
	import { APP_VERSION, type ToolId } from './lib/config/tools';
	import {
		configureOAuthIdentity,
		restoreSession,
		signOut,
		type DesktopSession
	} from './lib/oauth/client';
	import { buildDiagnostics, describeError, type UiError } from './lib/diagnostics/report';
	import { openExternalUrl } from './lib/files/read';

	interface AppInfo {
		version: string;
		os: string;
		arch: string;
		plcUrl?: string | null;
		handleResolver?: string | null;
	}

	interface Notice {
		error: UiError;
		diagnostics: string;
	}

	let selected = $state<ToolId | null>(null);
	let session = $state.raw<DesktopSession | null>(null);
	let restoring = $state(true);
	let signingOut = $state(false);
	let flowBusy = $state(false);
	let notice = $state<Notice | null>(null);
	let appInfo = $state.raw<AppInfo>({
		version: APP_VERSION,
		os: typeof navigator === 'undefined' ? 'unknown' : navigator.platform,
		arch: ''
	});
	let announce = $state('');

	function platformLabel(): string {
		return [appInfo.os, appInfo.arch].filter(Boolean).join(' ') || 'unknown';
	}

	function setNotice(error: unknown, step: string): void {
		notice = {
			error: describeError(error, 'croft.click'),
			diagnostics: buildDiagnostics({
				appVersion: appInfo.version,
				platform: platformLabel(),
				tool: selected ?? 'home',
				step,
				error
			})
		};
	}

	onMount(() => {
		if (!isTauri()) {
			restoring = false;
			return;
		}
		void (async () => {
			try {
				const info = await invoke<AppInfo>('app_info');
				appInfo = info;
				configureOAuthIdentity({
					plcUrl: info.plcUrl ?? undefined,
					handleResolver: info.handleResolver ?? undefined
				});
			} catch {
				// keep fallback info and public network defaults
			}
			try {
				const restored = await restoreSession();
				if (restored) {
					session = restored;
					announce = restored.handle
						? `Signed in as @${restored.handle}.`
						: 'Signed in with your saved account.';
				}
			} catch (error) {
				setNotice(error, 'restore saved sign-in');
			} finally {
				restoring = false;
			}
		})();
	});

	function handleSignedIn(next: DesktopSession): void {
		session = next;
		notice = null;
		announce = next.handle ? `Signed in as @${next.handle}.` : 'Signed in.';
	}

	async function handleSignOut(): Promise<void> {
		if (flowBusy || signingOut) return;
		signingOut = true;
		notice = null;
		try {
			await signOut();
			session = null;
			selected = null;
			announce = 'Signed out. Saved sign-in data was removed from the keychain.';
		} catch (error) {
			setNotice(error, 'sign out');
		} finally {
			signingOut = false;
		}
	}

	async function handleOpenSite(): Promise<void> {
		try {
			await openExternalUrl('https://croft.click');
		} catch (error) {
			setNotice(error, 'open website');
		}
	}
</script>

<a class="skip-link" href="#main">Skip to content</a>

<div class="app-shell">
	<header class="app-header">
		<button
			type="button"
			class="brand"
			onclick={() => {
				if (!flowBusy) selected = null;
			}}
			disabled={flowBusy}
			aria-label="croft.click desktop home"
		>
			<img src={brand} alt="" width="28" height="28" />
			<span class="brand-text">
				<span class="brand-name">croft.click</span>
				<span class="brand-sub">desktop</span>
			</span>
		</button>

		<div class="header-right">
			{#if session}
				<span class="account-chip" title={session.did}>
					{session.handle ? `@${session.handle}` : session.did}
				</span>
				<button
					type="button"
					class="btn-ghost header-signout"
					onclick={handleSignOut}
					disabled={flowBusy || signingOut}
					title={flowBusy ? 'Wait for the current task to finish, or stop it' : undefined}
				>
					<LogOut size={14} aria-hidden="true" />
					{signingOut ? 'Signing out...' : 'Sign out'}
				</button>
			{:else}
				<span class="version-pill">v{appInfo.version}</span>
			{/if}
		</div>
	</header>

	<p class="sr-only" role="status" aria-live="polite">{announce}</p>

	<main id="main" tabindex="-1">
		{#if notice}
			<ErrorPanel
				error={notice.error}
				diagnostics={notice.diagnostics}
				ondismiss={() => (notice = null)}
			/>
		{/if}

		{#if restoring}
			<div class="loading-card" role="status">
				<span class="spinner" aria-hidden="true"></span>
				Checking your saved sign-in...
			</div>
		{:else if selected === null}
			<ToolPicker onselect={(tool) => (selected = tool)} {session} />
		{:else if selected === 'malachite'}
			<MalachiteFlow
				{session}
				{appInfo}
				onsignedin={handleSignedIn}
				onback={() => (selected = null)}
				onbusychange={(busy) => (flowBusy = busy)}
			/>
		{:else if selected === 'geode'}
			<GeodeFlow
				{session}
				{appInfo}
				onsignedin={handleSignedIn}
				onback={() => (selected = null)}
				onbusychange={(busy) => (flowBusy = busy)}
			/>
		{:else if selected === 'tourmaline'}
			<TourmalineFlow
				{appInfo}
				onback={() => (selected = null)}
				onbusychange={(busy) => (flowBusy = busy)}
			/>
		{:else if selected === 'jasper'}
			<JasperFlow
				{session}
				{appInfo}
				onsignedin={handleSignedIn}
				onback={() => (selected = null)}
				onbusychange={(busy) => (flowBusy = busy)}
			/>
		{:else if selected === 'bismuth'}
			<BismuthFlow
				{appInfo}
				onback={() => (selected = null)}
				onbusychange={(busy) => (flowBusy = busy)}
			/>
		{/if}
	</main>

	<footer class="app-footer">
		<p class="privacy-line">
			<ShieldCheck size={15} aria-hidden="true" />
			Everything runs locally on this computer. No analytics, no tracking, no server storage.
		</p>
		<button type="button" class="link-btn" onclick={handleOpenSite}>croft.click</button>
	</footer>
</div>
