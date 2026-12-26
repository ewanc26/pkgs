// @ts-nocheck: a plain browser script against this page's own markup; script.test.ts runs it.
// The console sign-in callback page. It is inlined into the page as written, so
// it must stay a plain script: no imports and no syntax needing a build.
(async () => {
  const element = (id) => document.getElementById(id);
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const params = hash.has("state")
    ? hash
    : new URLSearchParams(window.location.search);

  // Before anything else, so the code leaves the address bar and history.
  window.history.replaceState(null, "", window.location.pathname);

  const state = params.get("state");
  const iss = params.get("iss");
  const code = params.get("code");
  const error = params.get("error");

  const status = (message) => {
    element("status").textContent = message;
  };

  if (!state || !iss || !(code || error)) {
    status(
      "There is no sign-in reply here. Start again from your console and scan the new code.",
    );
    return;
  }

  const hex = async (text) => {
    const digest = await window.crypto.subtle.digest(
      "SHA-384",
      new TextEncoder().encode(text),
    );
    return Array.from(new Uint8Array(digest, 0, 4), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  };

  const match = (await hex(`console-match\n${state}`)).toUpperCase();
  element("match").textContent = `${match.slice(0, 4)}-${match.slice(4)}`;
  const manual = code
    ? `${code}.${await hex(`console-manual\n${code}\n${state}\n${iss}`)}`
    : null;

  // Cut to a byte length on a character boundary, so an oversized value from
  // the server cannot get the whole deposit refused.
  const cut = (text, bytes) => {
    let out = "";
    let size = 0;
    for (const character of text) {
      size += new TextEncoder().encode(character).length;
      if (size > bytes) break;
      out += character;
    }
    return out;
  };

  const showManual = () => {
    if (!manual) return;
    element("manual-code").textContent = manual;
    element("manual").hidden = false;
  };

  element("request").hidden = false;
  if (error) {
    status(
      "The sign-in was not approved. Check the code below, then tell your console to stop waiting.",
    );
    element("type").hidden = true;
  } else {
    status("Does your console show this code?");
  }

  element("send").addEventListener("click", async () => {
    element("send").disabled = true;
    element("type").disabled = true;
    element("cancel").disabled = true;
    status("Sending…");

    const description = params.get("error_description");
    const body = code
      ? { state, iss, code }
      : {
          state,
          iss,
          error: cut(error, 64),
          ...(description === null
            ? {}
            : { error_description: cut(description, 512) }),
        };

    let sent;
    try {
      // Default mode: a "same-origin" request would send `Origin: null` under
      // this page's referrer policy, which the relay refuses.
      const response = await window.fetch(
        "/xrpc/click.croft.oauth.putCallback",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          // A stalled send must still end in the typed code.
          signal: AbortSignal.timeout(10_000),
        },
      );
      sent = response.ok;
    } catch {
      sent = false;
    }
    // A failure does not prove nothing arrived: the confirmation may be lost.
    const next = manual
      ? " If your console does not carry on within a few seconds, type this on it."
      : "";
    status(
      (sent
        ? "Sent. Your console should carry on."
        : "The relay did not confirm the reply.") + next,
    );
    element("request").hidden = true;
    showManual();
  });

  element("type").addEventListener("click", () => {
    element("request").hidden = true;
    status("Nothing was sent. Type this on your console.");
    showManual();
  });

  element("cancel").addEventListener("click", () => {
    element("request").hidden = true;
    status("Cancelled. Nothing was sent. You can close this page.");
  });
})();
