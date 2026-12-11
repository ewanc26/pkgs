<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import { LandingLayout } from '@ewanc26/landing-ui';
	import '@ewanc26/landing-ui/landing.css';
	import './layout.css';
	let { children } = $props();

	const webVersion: string = __WEB_VERSION__;
	const cliVersion: string = __CLI_VERSION__;
</script>

<LandingLayout
	name="malachite"
	logo={asset('logo/Malachite.svg')}
	logoAlt="Malachite"
	subtitle="Last.fm & Spotify → Teal"
	footerTagline="privacy-first scrobble import"
	footerSourceUrl="https://github.com/ewanc26/pkgs/tree/main/packages/malachite"
	homeUrl={resolve('/')}
	footerAboutUrl={resolve('/about')}
	{webVersion}
	{cliVersion}
>
	{@render children()}
</LandingLayout>
