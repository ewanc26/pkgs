# @ewanc26/geode

Import a ZIP of images as a [Colibri Social](https://colibri.social) custom
emoji pack.

Every PNG, WebP or GIF in the ZIP becomes one emoji, named after its file, and
all of them go into one pack. You can also import a single image: it becomes one
emoji in a pack named after the file (or `--pack-name`). The emoji and pack are written to your own
account as [Bluemoji](https://colibri.social/docs/users/integrations/bluemoji)
records, the same records Colibri writes when you upload emoji under
**Settings → My emoji packs**, so they also work in other apps that read
Bluemoji.

There is also a browser version, [geode-web](../geode-web), for
croft.click/geode.

## Install

```bash
pnpm add @ewanc26/geode
# or run the CLI without installing
pnpm dlx @ewanc26/geode --help
```

## What goes in the ZIP

- **Images**: PNG, WebP or GIF, up to 128 KB each (Colibri's limit). Files
  need a `.png`, `.apng`, `.gif` or `.webp` extension, and their real type is
  then checked from their bytes. Square images work best.
- **Names** come from file names: lowercased, with anything other than
  letters, digits and underscores turned into `_`, and cut to 32 characters.
  `Party Parrot.gif` becomes `:party_parrot:`. If two files end up with the same
  name, the later one gets a suffix (`party_parrot_2`).
- Folders are fine; images at any depth are imported. `__MACOSX`, `._*` and
  `.DS_Store` files are ignored, and anything else is skipped and listed.

## CLI

```bash
geode --input <emoji.zip or image> [options]
```

`geode tui` runs the same prompts and progress on the whole screen. PgUp and
PgDn scroll what has been printed, and the last 10,000 lines are printed to your
terminal on closing. It takes the same options, and wherever `geode` would print
plain text, so does `geode tui`.

| Option | Description |
| --- | --- |
| `--input`, `-i` | A ZIP of images, or one image to import as a single emoji (required) |
| `--pack-name`, `-n` | Pack name, up to 64 characters (default: the ZIP's file name) |
| `--description` | Pack description, up to 300 characters |
| `--prefix` | Put this in front of every emoji name, e.g. `blob_` |
| `--overwrite` | Replace emoji you already have under the same name with a different image |
| `--dry-run` | Show what would be imported without writing anything (still signs in, to compare with the emoji you have) |
| `--yes`, `-y` | Import without asking first |
| `--handle` | Account to import into. Needed the first time, or when several accounts are signed in |
| `--login` | Sign in through your browser and exit (with `--handle`) |
| `--logout` | Forget a saved sign-in |
| `--accounts` | List signed-in accounts |

Run `geode` with no arguments in a terminal to be asked for everything.

```bash
# Sign in once (opens your browser)
geode --login --handle you.bsky.social

# See what would happen
geode -i blobcats.zip --dry-run

# Import as a named pack, with every name starting blob_
geode -i blobcats.zip --pack-name "Blob cats" --prefix blob_

# Import one image as a single emoji
geode -i party-parrot.gif --prefix blob_
```

### Running it again

An import is safe to repeat, for example after stopping it part way:

- An emoji you already have **with the same image** is kept as it is.
- An emoji you already have **with a different image** under the same name is
  left alone and reported, unless you pass `--overwrite`. Use `--prefix` to
  import those under other names instead.
- A pack you already have **with the same name** is added to rather than
  duplicated, and emoji already in it are not added twice.

## Library

The ZIP reading and planning need no Node APIs, so a web frontend can share
them.

```ts
import { EmojiPublisher, planImport, readEmojiArchive } from '@ewanc26/geode'

const archive = await readEmojiArchive(zipBlob, { prefix: 'blob_' })
const publisher = new EmojiPublisher({ session }) // an OAuthSession
const plan = planImport(archive.emojis, await publisher.readExisting(), session.did, {
  packName: 'Blob cats',
})
const result = await publisher.run(plan)
```

## Records written

| Collection | Key | Per |
| --- | --- | --- |
| `blue.moji.collection.item` | the emoji name | emoji, with the image as a blob |
| `blue.moji.packs.pack` | TID | pack |
| `blue.moji.packs.packitem` | TID | emoji in the pack |
| `click.croft.toolkit.use` | TID | import that wrote emoji: only the count and a time, for croft.click usage stats |

Emoji are imported into your own account. Emoji for a Colibri Space (community)
are added through Colibri's AppView by members with the **Manage Space**
permission, which geode does not do.

## Licence

AGPL-3.0-only. Copyright (C) 2026 Ewan Croft.
