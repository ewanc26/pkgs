import { renderToString as renderRaw } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Card, Dropdown, InternalCard, NoiseImage, Pagination, SearchBar, Tabs, pageNumbers } from "./index";

/** React's server renderer splits adjacent text with comment markers; strip them for matching. */
const renderToString = (el: Parameters<typeof renderRaw>[0]) => renderRaw(el).replace(/<!-- -->/g, "");


describe("ui-react smoke", () => {
	it("renders a link card with badges and external icon", () => {
		const html = renderToString(
			<Card href="https://example.com" badges={[{ text: "New", color: "sage" }]} showExternalIcon>
				Body
			</Card>,
		);
		expect(html).toContain('href="https://example.com"');
		expect(html).toContain("New");
		expect(html).toContain("Body");
	});

	it("renders the loading and error states", () => {
		expect(renderToString(<Card loading />)).toContain("Loading content");
		expect(renderToString(<Card error errorMessage="Nope" />)).toContain("Nope");
	});

	it("renders an internal card as a link, button or region", () => {
		expect(renderToString(<InternalCard href="/x">x</InternalCard>)).toContain('href="/x"');
		expect(renderToString(<InternalCard onClick={() => {}}>x</InternalCard>)).toContain("<button");
		expect(renderToString(<InternalCard>x</InternalCard>)).toContain("<div");
	});

	it("renders tabs with the active tab selected", () => {
		const html = renderToString(
			<Tabs tabs={[{ id: "a", label: "A" }, { id: "b", label: "B" }]} activeTab="b" onTabChange={() => {}} />,
		);
		expect(html).toContain('aria-selected="true"');
		expect(html).toContain(">B<");
	});

	it("builds page numbers with ellipses", () => {
		expect(pageNumbers(1, 5)).toEqual([1, 2, 3, 4, 5]);
		expect(pageNumbers(5, 10)).toEqual([1, "...", 4, 5, 6, "...", 10]);
	});

	it("renders pagination only when there is more than one page", () => {
		const one = renderToString(
			<Pagination currentPage={1} totalPages={1} totalItems={3} itemsPerPage={10} onPageChange={() => {}} />,
		);
		expect(one).toBe("");
		const many = renderToString(
			<Pagination currentPage={2} totalPages={4} totalItems={40} itemsPerPage={10} onPageChange={() => {}} />,
		);
		expect(many).toContain("Go to next page");
		expect(many).toContain("Showing 11–20 of 40");
	});

	it("renders search and dropdown controls", () => {
		expect(renderToString(<SearchBar value="q" onChange={() => {}} resultCount={2} />)).toContain("Found 2 results");
		const html = renderToString(
			<Dropdown options={[{ value: "x", label: "X" }]} value="x" onChange={() => {}} label="Pick" />,
		);
		expect(html).toContain("<select");
		expect(html).toContain(">X<");
	});

	it("renders an image when a src is given, a noise canvas otherwise", () => {
		expect(renderToString(<NoiseImage src="/a.png" seed="s" alt="avatar" />)).toContain("<img");
		expect(renderToString(<NoiseImage seed="s" />)).toContain('aria-hidden="true"');
	});
});

import { DocumentCard, LinkCard, PostCard, ProfileCard, mockDocuments, mockProfile, mockProfileBare } from "./index";

describe("ui-react content cards", () => {
	const doc = mockDocuments[0];

	it("renders a document card with its publication and date", () => {
		const html = renderToString(<DocumentCard document={doc} locale="en-GB" />);
		expect(html).toContain(doc.title);
		expect(html).toContain(doc.publicationName ?? "");
		expect(html).toContain(`href="${doc.url}"`);
	});

	it("renders the post list, empty state and skeleton", () => {
		expect(renderToString(<PostCard documents={[doc]} />)).toContain("Recent Posts");
		expect(renderToString(<PostCard documents={[]} />)).toContain("No documents available");
		expect(renderToString(<PostCard documents={null} />)).toContain("Loading content");
	});

	it("renders a link card in both variants", () => {
		expect(renderToString(<LinkCard url="https://x.test/a" title="Go" description="d" />)).toContain("Go");
		expect(renderToString(<LinkCard url="https://x.test/a" title="Go" variant="button" />)).toContain("Go");
	});

	it("renders a profile card with compact stats and the handle", () => {
		const html = renderToString(
			<ProfileCard profile={mockProfile} locale="en-GB" />,
		);
		expect(html).toContain(`@${mockProfile.handle}`);
		expect(html).toMatch(/1\.2k/i);
		const bare = renderToString(<ProfileCard profile={mockProfileBare} locale="en-GB" />);
		expect(bare).toContain(`@${mockProfileBare.handle}`);
	});
});
