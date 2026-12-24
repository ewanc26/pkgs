<script lang="ts">
	import { resolve } from '$app/paths';
	import { LandingLayout } from '@ewanc26/landing-ui';
	import '@ewanc26/landing-ui/landing.css';
	import './layout.css';
	import logo from '#lib/assets/logo.svg';
	let { children } = $props();

	const webVersion: string = __WEB_VERSION__;
	const cliVersion: string = __CLI_VERSION__;
</script>

<LandingLayout
	webFonts={false}
	name="@mii"
	{logo}
	logoAlt="@mii"
	subtitle="Wii &amp; Wii U Miis"
	footerTagline="your Mii, your repo"
	footerSourceUrl="https://github.com/ewanc26/pkgs/tree/main/packages/mii"
	homeUrl={resolve('/')}
	footerAboutUrl={resolve('/about')}
	{webVersion}
	{cliVersion}
>
	{@render children()}
	{#snippet trademarks()}
		“Mii”, “Wii” and “Wii U” are trademarks of Nintendo. @mii is an unofficial project, not affiliated with or
		endorsed by Nintendo. See the <a href={`${resolve('/about')}#trademarks`}>trademark notice</a>.
	{/snippet}
</LandingLayout>
