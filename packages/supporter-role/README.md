# @ewanc26/supporter-role

A small bot that gives a **Supporter** role to members of a [Colibri Social](https://colibri.social) space when they are on a Bluesky list.

- When someone joins the space and is on the list, the bot adds the role straight away.
- Every `SUPPORTER_ROLE_RECONCILE_MINUTES` (default 15), it walks the whole space and grants the role to any supporter who lacks it. This catches joins that happened while the bot was offline, because Colibri does not replay membership events.

The package is private to the monorepo and is not published.

## Requirements

- A bot account that a space admin can invite to the space.
- The bot must hold the `role.manage` permission in the space, and the Supporter role must sit below the bot's highest role.
- The Supporter role must already exist. The bot does not create it.
- The supporters list must be a public Bluesky list.

## Configuration

All configuration is read from environment variables. Nothing is written to disk except the Colibri session file.

| Variable | Required | Description |
| --- | --- | --- |
| `SUPPORTER_ROLE_BOT_HANDLE` | yes | Bot account handle or DID |
| `SUPPORTER_ROLE_BOT_PASSWORD` | yes | Bot account password. Never commit it. |
| `SUPPORTER_ROLE_SPACE_DID` | yes | DID of the Colibri space |
| `SUPPORTER_ROLE_LIST` | yes | `bsky.app` list URL or `at://` list URI |
| `SUPPORTER_ROLE_ROLE_NAME` | no | Role name to grant (default `Supporter`) |
| `SUPPORTER_ROLE_INVITE` | no | Invite link. Used once if the bot is not yet a member. |
| `SUPPORTER_ROLE_SESSION_FILE` | no | Where the session is kept (default `.colibri-bot.json`, git-ignored) |
| `SUPPORTER_ROLE_RECONCILE_MINUTES` | no | Minutes between full reconciliations (default `15`) |
| `SUPPORTER_ROLE_PDS_URL`, `SUPPORTER_ROLE_PLC_URL`, `SUPPORTER_ROLE_APPVIEW` | no | Overrides for sandboxes such as Atmosphere in a Box |

## Running

```sh
pnpm --filter @ewanc26/supporter-role build
SUPPORTER_ROLE_SPACE_DID=did:plc:... \
SUPPORTER_ROLE_LIST=https://bsky.app/profile/<owner>/lists/<rkey> \
SUPPORTER_ROLE_BOT_HANDLE=<bot handle> \
SUPPORTER_ROLE_BOT_PASSWORD=... \
node packages/supporter-role/dist/bin.js
```

## How it works

- `setMemberRoles` replaces a member's whole role set. The bot reads each member's current roles and writes back that list with the Supporter role added, so existing roles are kept.
- If a member already holds the role, nothing is written.
- A failure on one member is logged and the run carries on.
- Removing someone from the list does not remove the role. The bot only grants.

## Testing

```sh
pnpm --filter @ewanc26/supporter-role test
```

The tests cover config parsing, list URL handling, role lookup, the grant decision, and a reconcile over several pages with fake members. They do not contact Colibri or Bluesky.

Testing the live join flow needs a Colibri AppView. Atmosphere in a Box provides a PDS and PLC directory only, so run live tests against a sandbox that also runs a Colibri AppView, and never against a real space.

## Licence

See the root [LICENSE](../../LICENSE).
