import { createHash } from "node:crypto";
import script from "./script.js?raw";

const style = `
:root { color-scheme: dark; }
body { margin: 0; padding: 2rem 1rem; background: #07090f; color: #e8ecf4; font: 1rem/1.5 system-ui, sans-serif; }
main { max-width: 26rem; margin: 0 auto; }
h1 { font-size: 1.25rem; }
#match, #manual-code { display: block; font-family: ui-monospace, monospace; overflow-wrap: anywhere; user-select: all; }
#match { font-size: 2rem; letter-spacing: 0.08em; margin-bottom: 1rem; }
button { display: block; width: 100%; margin-top: 0.75rem; padding: 0.75rem; font: inherit; color: inherit; background: #151a27; border: 1px solid #3a4258; border-radius: 0.5rem; }
[hidden] { display: none; }
`;

const source = (text: string) =>
  `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

export const contentSecurityPolicy = [
  "default-src 'none'",
  "img-src data:",
  `script-src ${source(script)}`,
  `style-src ${source(style)}`,
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/**
 * The whole callback page. It is separate from the site's layout so that it
 * loads nothing from anywhere else: no fonts, analytics or framework.
 */
export function callbackPage(clientName: string): string {
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta http-equiv="content-security-policy" content="${contentSecurityPolicy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<link rel="icon" href="data:,">
<title>Sign in to ${clientName} · croft.click</title>
<style>${style}</style>
</head>
<body>
<main>
<h1>Sign in to ${clientName}</h1>
<p id="status" role="status">Reading the sign-in reply…</p>
<noscript><p>This page needs JavaScript to finish signing in.</p></noscript>
<div id="request" hidden>
<strong id="match"></strong>
<p>If it does not match, or you have no console in front of you, cancel: someone may be trying to sign in as you.</p>
<button id="send" type="button">Send to my console</button>
<button id="type" type="button">Type it myself</button>
<button id="cancel" type="button">Cancel</button>
</div>
<div id="manual" hidden><code id="manual-code"></code></div>
</main>
<script>${script}</script>
</body>
</html>
`;
}
