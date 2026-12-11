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
	name="geode"
	{logo}
	logoAlt="geode"
	subtitle="ZIP → Colibri emoji pack"
	footerTagline="your emoji, your repo"
	footerSourceUrl="https://github.com/ewanc26/pkgs/tree/main/packages/geode"
	homeUrl={resolve('/')}
	footerAboutUrl={resolve('/about')}
	{webVersion}
	{cliVersion}
>
	{@render children()}
</LandingLayout>
