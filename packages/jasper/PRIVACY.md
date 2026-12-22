# Jasper Privacy Policy

**Last updated:** April 2026

## Summary

Jasper processes your Instagram export data **entirely on your local machine**. No data is sent to any third-party server except your chosen Grain, Spark or Bluesky account.

---

## Data Handling

### What Jasper Does With Your Data

1. **Reads** your Instagram export ZIP file or directory
2. **Extracts** photo files and metadata (captions, timestamps)
3. **Uploads** photos to your Grain, Spark or Bluesky account
4. **Creates** photo records with your original timestamps
5. **Logs** tool usage to your repository (if using OAuth)

### What Jasper Does NOT Do

- Send data to any third-party servers
- Store or transmit your Instagram data elsewhere
- Share your data with anyone

---

## Local Processing

All processing happens on your computer:

- **Parsing** — Instagram export is read and parsed locally
- **Image processing** — Photos are resized/converted locally using Sharp
- **Deduplication** — Existing posts are checked against your Grain account only
- **Usage logging** — If signed in via OAuth, Jasper creates a record in your repository using the `click.croft.toolkit.use` lexicon. This record contains only the count of photos imported and a timestamp.

Your Instagram export files are never modified. They remain exactly as downloaded from Instagram.

---

## Data Storage

Jasper stores the following on your local machine, alongside the other pkgs
tools' state under the shared `~/.local/state/ewanc26` directory. When
`XDG_STATE_HOME` is set, that directory is `$XDG_STATE_HOME/ewanc26` instead. An
existing `~/.ewanc26/jasper/` is moved there the next time Jasper runs:

| Location                          | Content              | Purpose                    |
| ---------------------------------- | -------------------- | -------------------------- |
| `~/.local/state/ewanc26/jasper/oauth.json`     | OAuth session tokens | Persistent login           |
| `~/.local/state/ewanc26/jasper/oauth-state/`   | OAuth state cache    | Authentication flow        |
| `~/.local/state/ewanc26/jasper/oauth-session/` | OAuth session data   | Authentication flow        |
| `~/.local/state/ewanc26/jasper/logs/`          | Debug log files      | Troubleshooting (optional) |

An existing legacy `~/.jasper/` directory from older versions is migrated
into `~/.local/state/ewanc26/jasper/` automatically the next time Jasper runs.

### File Permissions

Files in `~/.local/state/ewanc26/jasper/` are created with user-only permissions (mode `0600` for files, `0700` for directories) where supported.

### Deleting Stored Data

To remove all stored data:

```bash
rm -rf ~/.local/state/ewanc26/jasper
```

Or use the CLI:

```bash
jasper --logout  # Remove OAuth session
```

---

## Authentication

### OAuth

Jasper signs in only through OAuth. When you sign in:

1. Your browser opens to your PDS (e.g., bsky.app)
2. You approve the login request
3. A session token is stored locally
4. No passwords are stored

The session token allows Jasper to post to your account without needing your password. It is stored at `~/.local/state/ewanc26/jasper/oauth.json`, readable only by your user account. App passwords are no longer accepted.

---

## What Gets Uploaded

When you import posts, Jasper uploads to your Grain account:

- **Photo images** — Resized if over 1MB
- **Timestamp** — Original creation date from Instagram
- **Caption** — Post caption (as alt text)

This data becomes part of your public AT Protocol data repository and is subject to Grain's privacy policy.

---

## Your Responsibilities

By using Jasper, you agree to:

1. **Own the content** — Ensure you have the right to post your Instagram photos
2. **Respect copyright** — Photos containing third-party content may require permission
3. **Comply with terms** — Follow Grain's terms of service

---

## Children's Privacy

Jasper is not intended for users under 13 years of age. We do not knowingly collect personal information from children under 13.

---

## Security

### Recommendations

- Keep your Instagram export private — it contains personal data
- Delete your export after importing
- Sign out with `jasper --logout` on shared machines
- Review imported posts on Grain after importing

### Reporting Issues

If you discover a security vulnerability, please report it via [GitHub Issues](https://github.com/ewanc26/pkgs/issues).

---

## Changes to This Policy

This policy may be updated. The "Last updated" date at the top indicates the most recent change.

---

## Contact

For privacy concerns:

- **GitHub Issues:** https://github.com/ewanc26/pkgs/issues
- **Project:** https://github.com/ewanc26/pkgs/tree/main/packages/jasper

---

## Open Source

Jasper is open source software. You can audit the code:

- **Repository:** https://github.com/ewanc26/pkgs
- **Package:** `packages/jasper/`
- **License:** AGPL-3.0-only
