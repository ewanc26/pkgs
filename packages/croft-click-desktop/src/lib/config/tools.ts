import malachiteIcon from '../assets/tools/malachite.svg';
import opalIcon from '../assets/tools/opal.svg';
import jasperIcon from '../assets/tools/jasper.svg';
import bismuthIcon from '../assets/tools/bismuth.svg';
import geodeIcon from '../assets/tools/geode.svg';
import rockTumblIcon from '../assets/tools/rock-tumbl.svg';
import tourmalineIcon from '../assets/tools/tourmaline.svg';

export type ToolId =
	'malachite' | 'opal' | 'jasper' | 'bismuth' | 'geode' | 'rock-tumbl' | 'tourmaline';

export interface ToolDefinition {
	id: ToolId;
	name: string;
	heading: string;
	description: string;
	icon: string;
	accent: string;
	/** Whether this preview build includes the tool. */
	included: boolean;
}

export const TOOLS: ToolDefinition[] = [
	{
		id: 'malachite',
		name: 'Malachite',
		heading: 'Listening history to Teal',
		description:
			'Import a Last.fm CSV or Spotify JSON export into your Teal.fm account, with duplicates skipped and an optional Rocksky cross-post.',
		icon: malachiteIcon,
		accent: '#21ca81',
		included: true
	},
	{
		id: 'opal',
		name: 'Opal',
		heading: 'Microblogs to Bluesky',
		description:
			'Convert posts from other networks into Bluesky posts with their original timestamps.',
		icon: opalIcon,
		accent: '#84ddeb',
		included: false
	},
	{
		id: 'jasper',
		name: 'Jasper',
		heading: 'Instagram export preview',
		description: 'See what an Instagram export holds. Importing is not in the app yet.',
		icon: jasperIcon,
		accent: '#e65733',
		included: true
	},
	{
		id: 'bismuth',
		name: 'Bismuth',
		heading: 'standard.site to Markdown',
		description:
			'Save a standard.site publication, or a single JSON record, as Markdown files. No sign-in needed.',
		icon: bismuthIcon,
		accent: '#bd73e8',
		included: true
	},
	{
		id: 'geode',
		name: 'Geode',
		heading: 'Images to a Colibri emoji pack',
		description: 'Turn a ZIP of images into a Colibri Social custom emoji pack.',
		icon: geodeIcon,
		accent: '#b08cf0',
		included: true
	},
	{
		id: 'rock-tumbl',
		name: 'rock-tumbl',
		heading: 'Tumblr to standard.site',
		description: 'Convert a Tumblr export into standard.site documents and media.',
		icon: rockTumblIcon,
		accent: '#cf8f52',
		included: false
	},
	{
		id: 'tourmaline',
		name: 'Tourmaline',
		heading: 'Teal.fm listening analyser',
		description:
			'Count your Teal.fm plays: top artists, tracks and albums, and when you listen. No sign-in needed.',
		icon: tourmalineIcon,
		accent: '#e94984',
		included: true
	}
];

export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.1.0';
export const MALACHITE_VERSION =
	typeof __MALACHITE_VERSION__ === 'string' ? __MALACHITE_VERSION__ : '';
export const DESKTOP_CLIENT_AGENT = `croft-click-desktop/${APP_VERSION}`;
