import { useState, type CSSProperties, type ReactNode } from "react";
import {
	Card,
	DocumentCard,
	Dropdown,
	InternalCard,
	LinkCard,
	NoiseImage,
	Pagination,
	PostCard,
	ProfileCard,
	SearchBar,
	Tabs,
	mockDocumentStates,
	mockDocuments,
	mockProfile,
	mockProfileBare,
	pageNumbers,
} from "@ewanc26/ui-react";
import {
	LandingLayout,
	SearchInput,
	SectionHeading,
	SupportSection,
	WaitBanner,
} from "@ewanc26/landing-ui-react";

/*
 * Private component gallery. Every value here is fabricated: example.com URLs,
 * mock fixtures and placeholder labels. Do not add real account data.
 */

const page: CSSProperties = {
	maxWidth: 960,
	margin: "0 auto",
	padding: "32px 24px 96px",
	fontFamily: "system-ui, -apple-system, sans-serif",
	color: "#1a1a1a",
	lineHeight: 1.5,
};

const sectionStyle: CSSProperties = {
	borderTop: "1px solid #ccc",
	paddingTop: 24,
	marginTop: 40,
};

const stateStyle: CSSProperties = {
	margin: "20px 0 8px",
	fontSize: 13,
	fontWeight: 600,
	color: "#555",
	textTransform: "uppercase",
	letterSpacing: "0.05em",
};

const pad = 16;

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section style={sectionStyle}>
			<h2 style={{ fontSize: 22, margin: "0 0 4px" }}>{title}</h2>
			{children}
		</section>
	);
}

function State({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div>
			<h3 style={stateStyle}>{label}</h3>
			<div>{children}</div>
		</div>
	);
}

function TabsDemo() {
	const [active, setActive] = useState("posts");
	return (
		<Tabs
			tabs={[
				{ id: "posts", label: "Posts" },
				{ id: "notes", label: "Notes" },
				{ id: "archive", label: "Archive" },
			]}
			activeTab={active}
			onTabChange={setActive}
		/>
	);
}

function SearchBarDemo() {
	const [value, setValue] = useState("mock");
	return <SearchBar value={value} onChange={setValue} placeholder="Search mock posts" resultCount={2} />;
}

function DropdownDemo() {
	const [value, setValue] = useState("b");
	return (
		<Dropdown
			id="gallery-dropdown"
			label="Sort by"
			options={[
				{ value: "a", label: "Newest first" },
				{ value: "b", label: "Oldest first" },
				{ value: "c", label: "Title" },
			]}
			value={value}
			onChange={setValue}
		/>
	);
}

const PaginationDemo = ({ current }: { current: number }) => (
	<Pagination
		currentPage={current}
		totalPages={12}
		totalItems={120}
		itemsPerPage={10}
		onPageChange={() => undefined}
	/>
);

const soonMs = Date.now() + 5 * 60 * 1000;

const searchItems = [
	{ id: "mock-one", label: "Mock result one" },
	{ id: "mock-two", label: "Mock result two" },
];

const placeholderLogo =
	"data:image/svg+xml;utf8," +
	encodeURIComponent(
		'<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22"><rect width="22" height="22" rx="4" fill="#888"/></svg>',
	);

export function Gallery() {
	return (
		<main style={page}>
			<h1 style={{ fontSize: 30, margin: "0 0 8px" }}>Component gallery</h1>
			<p style={{ margin: 0, color: "#555" }}>
				Every shared component from <code>@ewanc26/ui-react</code> and <code>@ewanc26/landing-ui-react</code>, in its
				main states, using fabricated fixtures only.
			</p>

			<Section title="Card">
				<State label="Variants">
					<div style={{ display: "grid", gap: pad, gridTemplateColumns: "repeat(2, 1fr)" }}>
						<Card variant="default">default</Card>
						<Card variant="elevated">elevated</Card>
						<Card variant="flat">flat</Card>
						<Card variant="outline">outline</Card>
					</div>
				</State>
				<State label="Link">
					<Card href="https://example.com/card-link" showExternalIcon>
						A card that links out
					</Card>
				</State>
				<State label="Loading">
					<Card loading />
				</State>
				<State label="Error">
					<Card error errorMessage="Mock error message" />
				</State>
				<State label="With badges">
					<Card
						badges={[
							{ text: "Mint", color: "mint" },
							{ text: "Sage", color: "sage", variant: "soft" },
							{ text: "Jade", color: "jade" },
							{ text: "Ink", color: "ink", variant: "soft" },
						]}
					>
						Card content under the badges
					</Card>
				</State>
			</Section>

			<Section title="InternalCard">
				<State label="Link">
					<InternalCard href="https://example.com/internal-link">Internal link tile</InternalCard>
				</State>
				<State label="Button">
					<InternalCard onClick={() => undefined}>Internal button tile</InternalCard>
				</State>
				<State label="Static">
					<InternalCard>Static tile</InternalCard>
				</State>
			</Section>

			<Section title="Tabs">
				<State label="Active tab">
					<TabsDemo />
				</State>
			</Section>

			<Section title="Pagination">
				<State label="Page 1 of 12">
					<PaginationDemo current={1} />
				</State>
				<State label="Page 5 of 12">
					<PaginationDemo current={5} />
				</State>
				<State label="pageNumbers(5, 12)">
					<code>{pageNumbers(5, 12).join(" ")}</code>
				</State>
			</Section>

			<Section title="SearchBar">
				<State label="With result count">
					<SearchBarDemo />
				</State>
			</Section>

			<Section title="Dropdown">
				<State label="With selected value">
					<DropdownDemo />
				</State>
			</Section>

			<Section title="NoiseImage">
				<State label="With src">
					<NoiseImage
						src="https://example.com/images/noise.png"
						seed="mock-seed-a"
						alt="Mock image"
						className="h-32 w-32 rounded-lg object-cover"
					/>
				</State>
				<State label="Without src (noise canvas)">
					<NoiseImage seed="mock-seed-b" className="h-32 w-32 rounded-lg" />
				</State>
			</Section>

			<Section title="DocumentCard">
				<State label="With cover">
					<DocumentCard document={mockDocuments[0]} />
				</State>
				<State label="Without cover">
					<DocumentCard document={mockDocuments[1]} />
				</State>
			</Section>

			<Section title="LinkCard">
				<State label="Default">
					<LinkCard
						url="https://example.com/link-card"
						title="Mock link card"
						emoji="🧪"
						description="A fabricated description"
						badges={[{ text: "Mock", color: "mint" }]}
						meta="Fabricated meta line"
					/>
				</State>
				<State label="Button">
					<LinkCard url="https://example.com/link-button" title="Mock link button" variant="button" />
				</State>
			</Section>

			<Section title="PostCard">
				<State label="Loading">
					<PostCard documents={mockDocumentStates.loading} />
				</State>
				<State label="Empty">
					<PostCard documents={mockDocumentStates.empty} />
				</State>
				<State label="Populated">
					<PostCard documents={mockDocumentStates.populated} />
				</State>
			</Section>

			<Section title="ProfileCard">
				<State label="Loading">
					<ProfileCard profile={null} />
				</State>
				<State label="Populated">
					<ProfileCard profile={mockProfile} />
				</State>
				<State label="Bare (no display name)">
					<ProfileCard profile={mockProfileBare} />
				</State>
			</Section>

			<Section title="SectionHeading">
				<State label="With index and sub">
					<SectionHeading index="02" title="Mock heading" sub="A fabricated subtitle for the section." />
				</State>
			</Section>

			<Section title="SupportSection">
				<State label="Default">
					<SupportSection
						name="Mock Tool"
						kofiUrl="https://example.com/kofi"
						sponsorsUrl="https://example.com/sponsors"
						liberapayUrl="https://example.com/liberapay"
						githubUrl="https://example.com/mock-tool"
					/>
				</State>
			</Section>

			<Section title="WaitBanner">
				<State label="serverConfirmed: true, with onRetry">
					<WaitBanner waiting={{ resumeAt: soonMs, serverConfirmed: true }} onRetry={() => undefined} />
				</State>
				<State label="serverConfirmed: false, without onRetry">
					<WaitBanner waiting={{ resumeAt: soonMs, serverConfirmed: false }} />
				</State>
			</Section>

			<Section title="SearchInput">
				<State label="Stub search returning two fake items (type two or more characters)">
					<SearchInput
						search={async () => searchItems}
						renderItem={(item) => item.label}
						keyOf={(item) => item.id}
						onSelect={() => undefined}
						placeholder="Search mock items"
					/>
				</State>
			</Section>

			<Section title="LandingLayout">
				<State label="With fake nav links and footer text">
					<div style={{ border: "1px dashed #999" }}>
						<LandingLayout
							name="Mock Tool"
							logo={placeholderLogo}
							subtitle="A fabricated subtitle"
							navLinks={[
								{ label: "Mock link", href: "#mock-link" },
								{ label: "External mock", href: "https://example.com/external", external: true },
							]}
							footerTagline="Mock footer tagline"
							footerSourceUrl="https://example.com/source"
							supportUrl="https://example.com/support"
							directoryUrl="https://example.com/directory"
							webVersion="0.0.0"
							cliVersion="0.0.0"
						>
							<p style={{ padding: "16px 24px", margin: 0 }}>Layout page body</p>
						</LandingLayout>
					</div>
				</State>
			</Section>

			<Section title="Helpers (text only)">
				<p style={{ margin: "8px 0" }}>
					<code>createRetryFlag()</code> returns a one-shot flag with <code>request</code>, <code>consume</code> and{" "}
					<code>clear</code>. <code>guardRun()</code> warns before unload and keeps the screen awake while an import
					runs; it returns a cleanup function. Neither renders anything, so they are not shown here.
				</p>
			</Section>

			<Section title="Fixture data">
				<p style={{ margin: "8px 0" }}>
					Fixtures come from <code>@ewanc26/ui-react</code>: <code>mockDocuments</code>, <code>mockProfile</code>,{" "}
					<code>mockProfileBare</code> and <code>mockDocumentStates</code>. All use example.com URLs.
				</p>
			</Section>
		</main>
	);
}
