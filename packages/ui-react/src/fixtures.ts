/**
 * Shared sample data for previews, tests and mock UI states.
 *
 * Everything here is fabricated: `example.com` URLs, `did:plc:mock-*` identifiers
 * and invented titles. Do not replace these with real account data.
 */
import type { ProfileData, StandardSiteDocument } from "./types";

export const mockDocuments: StandardSiteDocument[] = [
	{
		title: "A mock post with a cover image",
		url: "https://example.com/posts/cover",
		description: "A fabricated description long enough to wrap across two lines in the card.",
		publicationName: "Mock Publication",
		coverImage: "https://example.com/images/cover.png",
		publishedAt: "2026-01-02T09:00:00Z",
		tags: ["mock", "fixture"],
	},
	{
		title: "A mock post without a cover",
		url: "https://example.com/posts/plain",
		description: "Plain text post used to check the card without media.",
		publicationName: "Mock Publication",
		publishedAt: "2025-11-20T18:30:00Z",
	},
	{
		title: "An untagged mock post",
		url: "https://example.com/posts/untagged",
		publishedAt: "2025-06-08T12:00:00Z",
		tags: [],
	},
];

export const mockProfile: ProfileData = {
	did: "did:plc:mock-profile",
	handle: "mock.example.com",
	displayName: "Mock Profile",
	description: "A fabricated bio for previewing the profile card.",
	pronouns: "they/them",
	avatar: undefined,
	banner: undefined,
	postsCount: 1200,
	followersCount: 3400,
	followsCount: 56,
};

/** A profile with no display name, to check the handle fallback and initials. */
export const mockProfileBare: ProfileData = {
	did: "did:plc:mock-bare",
	handle: "bare.example.com",
	postsCount: 0,
	followersCount: 0,
	followsCount: 0,
};

/** The three states a list-of-documents panel can show. */
export const mockDocumentStates = {
	loading: null,
	empty: [] as StandardSiteDocument[],
	populated: mockDocuments,
} as const;
