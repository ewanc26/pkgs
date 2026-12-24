import { describe, expect, it, vi } from "vitest";
import { callbackPage, contentSecurityPolicy } from "./page";
import script from "./script.js?raw";

const state = "c29tZS1yYW5kb20tc3RhdGUtdmFsdWUtZm9yLXRlc3Rz";
const iss = "https://pds.example.com";
const code = "cod-0123456789abcdef";
const reply = new URLSearchParams({ state, iss, code }).toString();

/** Runs the page script against a stand-in browser. */
async function open({ hash = "", search = "", ok = true }) {
  const elements = new Map<string, ReturnType<typeof make>>();
  const make = () => ({
    textContent: "",
    hidden: false,
    disabled: false,
    click: undefined as undefined | (() => unknown),
    addEventListener(_type: string, listener: () => unknown) {
      this.click = listener;
    },
  });
  const element = (id: string) => {
    if (!elements.has(id)) elements.set(id, make());
    return elements.get(id)!;
  };
  const window = {
    location: { hash, search, pathname: "/oauth/cobalt/callback" },
    history: { replaceState: vi.fn() },
    crypto,
    fetch: vi.fn().mockResolvedValue({ ok }),
  };
  new Function("window", "document", script)(window, {
    getElementById: element,
  });
  await vi.waitFor(() => expect(element("status").textContent).not.toBe(""));
  const click = async (id: string) => element(id).click!();
  return { window, element, click };
}

describe("the callback page", () => {
  it("clears the address bar, shows the match code and sends nothing", async () => {
    const { window, element } = await open({ hash: `#${reply}` });
    expect(window.history.replaceState).toHaveBeenCalledWith(
      null,
      "",
      "/oauth/cobalt/callback",
    );
    expect(element("match").textContent).toBe("D21F-0EDF");
    expect(window.fetch).not.toHaveBeenCalled();
  });

  it("deposits only when asked, then still offers the typed code", async () => {
    const { window, element, click } = await open({ search: `?${reply}` });
    await click("send");
    expect(window.fetch).toHaveBeenCalledExactlyOnceWith(
      "/xrpc/click.croft.oauth.putCallback",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ state, iss, code }),
        signal: expect.any(AbortSignal),
      },
    );
    expect(element("manual-code").textContent).toBe(`${code}.47943552`);
    expect(element("manual").hidden).toBe(false);
  });

  it("offers the typed code when the relay does not confirm", async () => {
    const { element, click } = await open({ hash: `#${reply}`, ok: false });
    await click("send");
    expect(element("status").textContent).toContain("did not confirm");
    expect(element("manual-code").textContent).toBe(`${code}.47943552`);
  });

  it("offers the typed code when the send fails or times out", async () => {
    const { window, element, click } = await open({ hash: `#${reply}` });
    window.fetch.mockRejectedValue(new DOMException("", "TimeoutError"));
    await click("send");
    expect(element("manual").hidden).toBe(false);
  });

  it.each([
    ["type", true],
    ["cancel", false],
  ])("sends nothing on %s", async (button, typed) => {
    const { window, element, click } = await open({ hash: `#${reply}` });
    await click(button);
    expect(window.fetch).not.toHaveBeenCalled();
    expect(element("manual-code").textContent !== "").toBe(typed);
  });

  it("cuts an oversized error description to the relay's limit", async () => {
    const error = new URLSearchParams({
      state,
      iss,
      error: "access_denied",
      error_description: "é".repeat(400),
    });
    const { window, click } = await open({ hash: `#${error}` });
    await click("send");
    const body = JSON.parse(window.fetch.mock.calls[0]![1].body);
    expect(body.error_description).toBe("é".repeat(256));
  });

  it("does nothing with an incomplete reply", async () => {
    const { window, element } = await open({ search: "?code=x" });
    expect(element("status").textContent).toContain("no sign-in reply");
    expect(window.history.replaceState).toHaveBeenCalled();
    expect(element("send").click).toBeUndefined();
  });

  it("loads nothing else and allows only its own script", () => {
    const page = callbackPage("Cobalt for Wii U");
    expect(page).not.toMatch(/src=|@import|url\(|https?:\/\//);
    expect(script).not.toContain("</script");
    expect(contentSecurityPolicy).toContain("default-src 'none'");
    expect(contentSecurityPolicy).not.toContain("unsafe");
  });
});
