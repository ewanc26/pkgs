/**
 * Minimal shapes for the AT Protocol records these cards render. They mirror the
 * fields used from @ewanc26/atproto, so the React packages carry no dependency on it.
 */
export interface StandardSiteDocument {
	title: string;
	url: string;
	description?: string;
	publicationName?: string;
	coverImage?: string;
	publishedAt: string;
	tags?: string[];
}

export interface ProfileData {
	did: string;
	handle: string;
	displayName?: string;
	description?: string;
	pronouns?: string;
	avatar?: string;
	banner?: string;
	postsCount: number;
	followersCount: number;
	followsCount: number;
}
