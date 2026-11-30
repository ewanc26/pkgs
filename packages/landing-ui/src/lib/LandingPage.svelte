<script lang="ts">
	import type { Snippet } from 'svelte';
	import { ArrowRight, Heart, ArrowUpRight } from '@lucide/svelte';
	import SupportSection from './SupportSection.svelte';
	import SectionHeading from './SectionHeading.svelte';

type FeatureIcon = import('svelte').Component | string;

interface Feature {
	icon: FeatureIcon;
		title: string;
		description: string;
	}

	interface Step {
		title: string;
		description: string;
	}

	interface Sibling {
		name: string;
		url: string;
		description: string;
	}

	interface Props {
		name: string;
		logo: string;
		logoAlt?: string;
		eyebrow?: string;
		heading: Snippet;
		sub: Snippet;
		ctaHref?: string;
		ctaLabel?: string;
		ctaSub?: string;
		githubUrl?: string;
		features: Feature[];
		steps: Step[];
		/** Heading above the feature grid. Set '' to hide. */
		featuresHeading?: string;
		/** Heading above the steps list. */
		stepsHeading?: string;
		siblings?: Sibling[];
		/** Heading above the sibling-project grid. */
		siblingsHeading?: string;
		/** One-line framing for the sibling-project grid. */
		siblingsSub?: string;
		/** Link to the full tool directory, shown under the sibling grid. */
		directoryUrl?: string;
		/** Set false to hide the support section on this page. */
		showSupport?: boolean;
		kofiUrl?: string;
		sponsorsUrl?: string;
		heroAction?: Snippet;
		ctaAction?: Snippet;
		children?: Snippet;
	}

	let {
		name,
		logo,
		logoAlt = name,
		eyebrow,
		heading,
		sub,
		ctaHref,
		ctaLabel,
		ctaSub,
		githubUrl,
		features,
		steps,
		featuresHeading = 'What it does',
		stepsHeading = 'How it works',
		siblings = [],
		siblingsHeading = 'More tools like this one',
		siblingsSub = 'Same idea, different platform — all free and open source.',
		directoryUrl = 'https://croft.click',
		showSupport = true,
		kofiUrl,
		sponsorsUrl,
		heroAction,
		ctaAction,
		children
	}: Props = $props();
</script>

<main>
	<!-- ── Hero ───────────────────────────────────────────────────────────────── -->
	<section class="hero">
		<div class="logo-wrap">
			<img src={logo} alt={logoAlt} width={120} height={120} />
		</div>
		<p class="wordmark">{name}</p>
		{#if eyebrow}
			<p class="eyebrow">{eyebrow}</p>
		{/if}
		<h1>{@render heading()}</h1>
		<p class="sub">{@render sub()}</p>
		<div class="hero-actions">
			{#if heroAction}
				{@render heroAction()}
			{:else}
				{#if ctaHref && ctaLabel}
					<a href={ctaHref} class="btn-primary">
						{ctaLabel} <ArrowRight size={16} />
					</a>
				{/if}
				{#if githubUrl}
					<a href={githubUrl} target="_blank" rel="noopener" class="btn-ghost">
						View on GitHub
					</a>
				{/if}
				<a
					href="https://ewancroft.uk/support"
					class="btn-ghost"
				>
					<Heart size={14} /> Support
				</a>
			{/if}
		</div>
	</section>

	<!-- ── Features ───────────────────────────────────────────────────────────── -->
	{#if features.length}
		<section class="features-section">
			{#if featuresHeading}
				<SectionHeading index="01" title={featuresHeading} />
			{/if}
			<div class="features">
			{#each features as feature}
				<div class="feature-card">
				<span class="feature-icon">
					{#if typeof feature.icon === 'string'}
						<img src={feature.icon} alt={feature.title} width="20" height="20" class="feature-image" />
					{:else}
						<feature.icon size={20} />
					{/if}
				</span>
					<h3>{feature.title}</h3>
					<p>{feature.description}</p>
				</div>
			{/each}
			</div>
		</section>
	{/if}

	<!-- ── How it works ───────────────────────────────────────────────────────── -->
	{#if steps.length}
		<section class="how">
			<SectionHeading index="02" title={stepsHeading} />
			<ol class="steps-list">
				{#each steps as step, i}
					<li>
						<span class="step-num">{i + 1}</span>
						<div>
							<strong>{step.title}</strong>
							<p>{step.description}</p>
						</div>
					</li>
				{/each}
			</ol>
		</section>
	{/if}

	<!-- ── CTA ────────────────────────────────────────────────────────────────── -->
	{#if ctaAction ?? (ctaHref && ctaSub)}
		<section class="cta">
			{#if ctaAction}
				{@render ctaAction()}
			{:else}
				<h2>Ready?</h2>
				<p>{ctaSub}</p>
				<a href={ctaHref} class="btn-primary">
					{ctaLabel} <ArrowRight size={16} />
				</a>
			{/if}
		</section>
	{/if}

	<!-- ── More tools ──────────────────────────────────────────────────────── -->
	{#if siblings.length}
		<section class="siblings">
			<SectionHeading index="03" title={siblingsHeading} sub={siblingsSub} />
			<div class="siblings-grid">
				{#each siblings as sibling}
					<a href={sibling.url} class="sibling-card">
						<span class="sibling-head">
							<strong>{sibling.name}</strong>
							<ArrowUpRight size={14} />
						</span>
						<p>{sibling.description}</p>
					</a>
				{/each}
			</div>
			{#if directoryUrl}
				<a href={directoryUrl} class="siblings-more">
					See the whole toolkit <ArrowRight size={13} />
				</a>
			{/if}
		</section>
	{/if}

	<!-- ── Support ───────────────────────────────────────────────── -->
	{#if showSupport}
		<SupportSection {name} {githubUrl} {kofiUrl} {sponsorsUrl} />
	{/if}

	<!-- ── Extra content ─────────────────────────────────────────────────────── -->
	{#if children}
		{@render children()}
	{/if}
</main>

<style>
	main {
		max-width: 880px;
		margin: 0 auto;
		padding: 4rem 1.5rem 5rem;
	}

	/* ── Hero ─────────────────────────────────────────────────────────────────── */
	.hero {
		position: relative;
		text-align: center;
		padding: 3rem 0 3.5rem;
	}

	.hero::before {
		content: '';
		position: absolute;
		top: -3rem;
		left: 50%;
		/* Capped to the hero width: on phones 130% overflowed the viewport. */
		width: min(720px, 100%);
		height: 420px;
		transform: translateX(-50%);
		background: radial-gradient(ellipse 50% 50% at 50% 0%, var(--accent-glow), transparent 70%);
		pointer-events: none;
		z-index: -1;
	}

	.logo-wrap {
		display: flex;
		justify-content: center;
		color: var(--accent);
		margin-bottom: 0.75rem;
		filter: drop-shadow(0 0 24px var(--accent-glow));
	}

	.wordmark {
		font-size: clamp(2rem, 5vw, 2.75rem);
		font-weight: 600;
		letter-spacing: -0.02em;
		color: var(--text);
		margin: 0 0 0.5rem;
	}

	.eyebrow {
		display: inline-block;
		font-size: 0.7rem;
		font-family: 'JetBrains Mono', monospace;
		color: var(--accent);
		letter-spacing: 0.1em;
		text-transform: uppercase;
		margin: 0 0 1.5rem;
		padding: 0.3rem 0.7rem;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: color-mix(in srgb, var(--accent) 7%, transparent);
	}

	h1 {
		font-size: clamp(1.65rem, 4vw, 2.5rem);
		font-weight: 600;
		line-height: 1.2;
		letter-spacing: -0.03em;
		color: var(--text);
		margin: 0 0 1.25rem;
	}

	.sub {
		font-size: 1.05rem;
		color: var(--muted);
		line-height: 1.6;
		max-width: 480px;
		margin: 0 auto 2.25rem;
	}

	.hero-actions {
		display: flex;
		gap: 0.75rem;
		justify-content: center;
		flex-wrap: wrap;
	}

	/* ── Buttons ──────────────────────────────────────────────────────────────── */
	.btn-primary {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		background: var(--accent);
		color: var(--bg);
		font-weight: 600;
		font-size: 0.9rem;
		padding: 0.65rem 1.25rem;
		border-radius: 6px;
		border: none;
		width: auto;
		margin-top: 0;
		text-decoration: none;
		transition:
			background 0.2s ease,
			transform 0.2s cubic-bezier(0.16, 1, 0.3, 1),
			box-shadow 0.2s ease;
	}

	.btn-primary:hover {
		transform: translateY(-1px);
		box-shadow: 0 8px 24px -8px var(--accent-glow);
		text-decoration: none;
	}

	.btn-primary:active {
		transform: translateY(0);
	}

	/* ── Features ─────────────────────────────────────────────────────── */
	.features-section {
		margin-bottom: 4rem;
	}

	/* Centred rows of fixed-width cards, so a partial last row sits in the middle
	   instead of leaving empty grid cells on the right. */
	.features {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.75rem;
	}

	.features > .feature-card {
		flex: 0 1 calc((100% - 1.5rem) / 3);
		min-width: 0;
	}

	.feature-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 10px;
		padding: 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		box-shadow:
			0 1px 0 0 rgba(255, 255, 255, 0.03) inset,
			0 16px 32px -24px rgba(0, 0, 0, 0.5);
		transition:
			border-color 0.2s ease,
			transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.feature-card:hover {
		border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
		transform: translateY(-2px);
	}

	.feature-card:hover .feature-icon {
		background: color-mix(in srgb, var(--accent) 18%, transparent);
		border-color: color-mix(in srgb, var(--accent) 40%, var(--border));
	}

	.feature-icon {
		color: var(--accent);
		display: flex;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 34px;
		border-radius: 9px;
		background: color-mix(in srgb, var(--accent) 10%, transparent);
		border: 1px solid var(--border);
		transition:
			background 0.2s ease,
			border-color 0.2s ease;
	}

	.feature-image {
		display: block;
		width: 20px;
		height: 20px;
		object-fit: contain;
	}

	.feature-card h3 {
		font-size: 0.9rem;
		font-weight: 500;
		color: var(--text);
		margin: 0;
	}

	.feature-card p {
		font-size: 0.8rem;
		color: var(--muted);
		line-height: 1.5;
		margin: 0;
	}

	/* ── How it works ─────────────────────────────────────────────────────────── */
	.how {
		margin-bottom: 4rem;
	}

	h2 {
		font-size: 1.25rem;
		font-weight: 500;
		color: var(--text);
		margin: 0 0 1.5rem;
		letter-spacing: -0.02em;
	}

	.steps-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0;
	}

	.steps-list li {
		position: relative;
		display: flex;
		gap: 1.25rem;
		align-items: flex-start;
		padding: 1.1rem 0;
	}

	/* Continuous rail threading the step markers together. */
	.steps-list li::before {
		content: '';
		position: absolute;
		left: 13.5px;
		top: 0;
		bottom: 0;
		width: 1px;
		background: var(--border);
	}

	.steps-list li:first-child::before {
		top: 1.1rem;
	}

	.steps-list li:last-child::before {
		bottom: calc(100% - 1.1rem - 28px);
	}

	.step-num {
		position: relative;
		z-index: 1;
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: var(--surface);
		border: 1.5px solid var(--border);
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.75rem;
		font-family: 'JetBrains Mono', monospace;
		color: var(--accent);
		flex-shrink: 0;
		margin-top: 1px;
		box-shadow: 0 0 0 4px var(--accent-glow);
	}

	.steps-list strong {
		display: block;
		font-size: 0.9rem;
		font-weight: 500;
		color: var(--text);
		margin-bottom: 0.2rem;
	}

	.steps-list p {
		font-size: 0.825rem;
		color: var(--muted);
		line-height: 1.5;
		margin: 0;
	}

	/* ── CTA ──────────────────────────────────────────────────────────────────── */
	.cta {
		position: relative;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 12px;
		padding: 2.5rem;
		text-align: center;
		margin-bottom: 3rem;
		overflow: hidden;
		box-shadow:
			0 1px 0 0 rgba(255, 255, 255, 0.03) inset,
			0 24px 48px -32px rgba(0, 0, 0, 0.55);
	}

	.cta::before {
		content: '';
		position: absolute;
		inset: 0;
		background: radial-gradient(ellipse 60% 80% at 50% -10%, var(--accent-glow), transparent 65%);
		pointer-events: none;
	}

	.cta > * {
		position: relative;
	}

	.cta h2 {
		margin-bottom: 0.5rem;
	}

	.cta p {
		font-size: 0.875rem;
		color: var(--muted);
		margin: 0 0 1.75rem;
	}

	/* ── More tools ──────────────────────────────────────────────────────────── */
	.siblings {
		margin-bottom: 3rem;
	}

	.siblings-more {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		margin-top: 1rem;
		font-size: 0.8rem;
		color: var(--muted);
		text-decoration: none;
		transition: color 0.15s ease;
	}

	.siblings-more:hover {
		color: var(--accent);
		text-decoration: none;
	}

	.sibling-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		color: var(--muted);
	}

	.sibling-card:hover .sibling-head {
		color: var(--accent);
	}

	.siblings-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		gap: 0.75rem;
	}

	.sibling-card {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 10px;
		padding: 1rem 1.25rem;
		text-decoration: none;
		box-shadow:
			0 1px 0 0 rgba(255, 255, 255, 0.03) inset,
			0 16px 32px -24px rgba(0, 0, 0, 0.5);
		transition:
			border-color 0.2s ease,
			transform 0.2s cubic-bezier(0.16, 1, 0.3, 1),
			box-shadow 0.2s ease;
	}

	.sibling-card:hover {
		border-color: var(--accent);
		transform: translateY(-2px);
		box-shadow:
			0 1px 0 0 rgba(255, 255, 255, 0.03) inset,
			0 20px 36px -20px var(--accent-glow);
	}

	.sibling-card strong {
		font-size: 0.9rem;
		font-weight: 500;
		color: var(--text);
	}

	.sibling-card p {
		font-size: 0.8rem;
		color: var(--muted);
		line-height: 1.5;
		margin: 0;
	}

	/* ── Responsive ───────────────────────────────────────────────────── */
	@media (max-width: 640px) {
		main {
			padding: 2.5rem 1.25rem 4rem;
		}
		.features-section,
		.how {
			margin-bottom: 3rem;
		}
	}
	@media (max-width: 480px) {
		.hero {
			padding: 1.5rem 0 2.5rem;
		}
		.features > .feature-card {
			flex-basis: calc((100% - 0.75rem) / 2);
		}
		.cta {
			padding: 1.75rem 1.25rem;
		}
	}
	@media (max-width: 360px) {
		.features > .feature-card {
			flex-basis: 100%;
		}
	}
</style>
