export interface Project {
	name: string;
	slug: string;
	url: string;
	heading: string;
	description: string;
	accent: string;
	logo: string;
	/** Former `<tool>.croft.click` hosts that still redirect here and still receive mentions. */
	legacyUrls?: string[];
}

export const coreProjects: Project[] = [
	{
		name: 'Jasper',
		slug: 'jasper',
		url: 'https://croft.click/jasper',
		legacyUrls: ['https://jasper.croft.click'],
		heading: 'Instagram → Grain & Spark',
		description:
			'Import your photos, stories, and videos from an Instagram data export. Original timestamps preserved, duplicates skipped.',
		accent: '#e65733',
		logo: '/jasper.svg'
	},
	{
		name: 'Malachite',
		slug: 'malachite',
		url: 'https://croft.click/malachite',
		legacyUrls: ['https://malachite.croft.click'],
		heading: 'Last.fm, Spotify, Apple, YT Music & ListenBrainz scrobbles → Teal',
		description:
			'Import your listening history from Last.fm, Spotify, Apple Music, YouTube Music, and ListenBrainz. Smart deduplication and sync support.',
		accent: '#21ca81',
		logo: '/malachite.svg'
	},
	{
		name: 'Bismuth',
		slug: 'bismuth',
		url: 'https://croft.click/bismuth',
		legacyUrls: ['https://bismuth.croft.click'],
		heading: 'standard.site → Markdown',
		description:
			'Convert ATProto richtext-block documents from Leaflet, Pckt, and Offprint to Markdown in your browser.',
		accent: '#bd73e8',
		logo: '/bismuth.svg'
	},
	{
		name: 'Opal',
		slug: 'opal',
		url: 'https://croft.click/opal',
		legacyUrls: ['https://opal.croft.click'],
		heading: 'Microblog → Bluesky',
		description:
			'Convert your posts from Twitter, Mastodon, Threads, and Nostr to AT Protocol Bluesky posts. Original timestamps preserved.',
		accent: '#84ddeb',
		logo: '/opal.svg'
	},
	{
		name: 'rock-tumbl',
		slug: 'rock-tumbl',
		url: 'https://croft.click/rock-tumbl',
		legacyUrls: ['https://rock-tumbl.croft.click'],
		heading: 'Tumblr → Standard.site',
		description:
			'Convert Tumblr blog exports into Standard.site documents. Publication creation, media upload, and AT Protocol publishing support.',
		accent: '#cf8f52',
		logo: '/rock-tumbl.svg'
	},
	{
		name: 'geode',
		slug: 'geode',
		url: 'https://croft.click/geode',
		legacyUrls: ['https://geode.croft.click'],
		heading: 'ZIP → Colibri emoji pack',
		description:
			'Turn a ZIP of PNG, WebP or GIF images into a Colibri Social custom emoji pack, stored as Bluemoji records in your own account.',
		accent: '#b08cf0',
		logo: '/geode.svg'
	}
];

export const extraProjects: Project[] = [
	{
		name: 'Hasharium',
		slug: 'hasharium',
		url: 'https://hasharium.croft.click',
		heading: 'DIDs → deterministic forms',
		description:
			'Observe and collect stable geometric specimens derived locally from decentralised identifiers.',
		accent: '#79c841',
		logo: '/hasharium.svg'
	},
	{
		name: 'Clyde',
		slug: 'clyde',
		url: 'https://clyde.croft.click',
		heading: 'Colibri Social bot',
		description:
			'A general-purpose bot for Colibri Social spaces: auto-roles, moderation, automod, logging and Atmosphere announcements. Named after the River Clyde (Abhainn Chluaidh).',
		accent: '#a5b4fc',
		logo: '/clyde.svg'
	},
	{
		name: 'Tourmaline',
		slug: 'tourmaline',
		url: 'https://croft.click/tourmaline',
		legacyUrls: ['https://tourmaline.croft.click'],
		heading: 'Teal.fm scrobble analyser',
		description:
			'Analyse your Teal.fm listening history. Personality archetypes, genre profiles, mood mapping, and share-to-Bluesky.',
		accent: '#e94984',
		logo: '/tourmaline.svg'
	},
	{
		name: '@mii',
		slug: 'mii',
		url: 'https://croft.click/mii',
		heading: 'Wii & Wii U Miis → your PDS',
		description:
			'Build a Wii or Wii U era Mii in your browser and keep it as a record on your own account. Import and export .rcd and .ffsd files; exports have not been tried on a console.',
		accent: '#3a98cc',
		logo: '/mii.svg'
	},
	{
		name: 'Devlog',
		slug: 'devlog',
		url: 'https://devlog.croft.click',
		heading: 'Changelog',
		description:
			'What changed, when, and why. An automated devlog published to AT Protocol via Sequoia.',
		accent: '#ddb43c',
		logo: '/devlog.svg'
	}
];

export const projects: Project[] = [...coreProjects, ...extraProjects];
