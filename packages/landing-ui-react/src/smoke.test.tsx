import { renderToString as renderRaw } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SectionHeading, SearchInput, SupportSection, WaitBanner, createRetryFlag } from "./index";

/** React's server renderer splits adjacent text with comment markers; strip them for matching. */
const renderToString = (el: Parameters<typeof renderRaw>[0]) => renderRaw(el).replace(/<!-- -->/g, "");


describe("landing-ui-react smoke", () => {
	it("renders a section heading with index and sub copy", () => {
		const html = renderToString(<SectionHeading index="02" title="Tools" sub="Pick one" />);
		expect(html).toContain("02");
		expect(html).toContain("Tools");
		expect(html).toContain("Pick one");
	});

	it("renders the support section with the default links and the star alternative", () => {
		const html = renderToString(<SupportSection name="Jasper" githubUrl="https://github.com/x/y" />);
		expect(html).toContain("Jasper is free");
		expect(html).toContain("https://ko-fi.com/ewancroft");
		expect(html).toContain("Star the repo");
	});

	it("renders the wait banner with the server-confirmed copy", () => {
		const html = renderToString(
			<WaitBanner waiting={{ resumeAt: Date.now() + 90_000, serverConfirmed: true }} onRetry={() => {}} />,
		);
		expect(html).toContain("your server asked us to slow down");
		expect(html).toContain("Try now");
	});

	it("renders the search input without suggestions initially", () => {
		const html = renderToString(
			<SearchInput<string>
				search={async () => []}
				renderItem={(s) => s}
				keyOf={(s) => s}
				onSelect={() => {}}
			/>,
		);
		expect(html).toContain('type="search"');
		expect(html).not.toContain('role="listbox"');
	});

	it("retry flag is consumed once", () => {
		const flag = createRetryFlag();
		flag.request();
		expect(flag.consume()).toBe(true);
		expect(flag.consume()).toBe(false);
	});
});

import { LandingLayout } from "./index";

describe("landing-ui-react layout", () => {
	it("renders header, body and footer with the trademark notice", () => {
		const html = renderToString(
			<LandingLayout name="Jasper" logo="/j.svg" footerTagline="Instagram import" footerSourceUrl="https://github.com/x">
				<p>BODY</p>
			</LandingLayout>,
		);
		expect(html).toContain("BODY");
		expect(html).toContain("trademark policy");
		expect(html).toContain("More tools");
	});
});
