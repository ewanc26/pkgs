# @ewanc26/mii-web

SvelteKit editor for Wii and Wii U era Miis, built on [`@ewanc26/mii`](../mii). Served at
`croft.click/mii`. Sign in with AT Protocol OAuth; Miis are saved as
`click.croft.mii.character` records on your own account.

## What it does

- Wii / Wii U toggle. It sets the record's `generation`, converts the Mii, greys out parts and
  ranges the Wii lacks (y-scales, wrinkles, makeup) and lists anything the target can't keep.
- Part grids in the in-game editor order for the Wii U (3dbrew's table), keyboard navigable
  (arrow keys, labelled radios). The Wii's in-game order isn't documented, so Wii grids are
  numeric.
- Sliders with each field's true range and a reset to its documented default.
- Colour swatches limited to each format's valid palette indices. The colours are
  `@ewanc26/mii`'s palettes, measured from a local reference renderer.
- A simplified drawing of the Mii being made (`MiiSketch.svelte`), used for the portrait and for
  the style pickers. Its shapes are rough versions of the real parts.
- A "Whole body" view: our own drawn body, head to feet, in the favourite colour with grey
  trousers. Height lengthens the torso, arms and legs; weight widens them. It is an original design
  with proportions measured from rendered pictures, not Nintendo's body model or scaling. A
  favourite Mii wears red trousers.
- Undo, and a randomiser that keeps the Mii's name, creator, birthday and sex.
- Optional face library: load `FFLResHigh.dat` from your own console and the preview shows the
  Mii's real head, lit, on the simplified body (`MiiHead.svelte`, drawn by `@ewanc26/mii`'s
  `drawHead`), which can be dragged or slid round to any side and given any of 19 expressions (only for
  looking; expressions aren't saved). The pickers show real parts too. A Wii Mii is shown as it would look on a Wii U. The file is read in your browser and kept in its
  IndexedDB (or in memory where that is refused); it never goes to a server or a PDS, and
  "Remove from this browser" deletes it. Nintendo textures and models are never bundled.
- List, create, edit, duplicate and delete Miis; mark one as "my Mii".
- Import and export `.rcd` (Wii) and `.ffsd` (Wii U). Identity fields in an imported file
  (Mii ID, system ID, creator MAC) are dropped and never written to a record.

## What it does not do yet

- **No real body.** Nintendo's body model isn't in the face library, so the body is our own drawing. When the head is turned it leans and narrows a little, but it doesn't turn in 3D. The Wii facial feature is saved but never drawn;
  without a face library the portrait is a sketch, and wrinkles and makeup aren't drawn either. PNG/GLB export and camera presets are not built; the sketch shown without a face library has no
  expressions.
- **Birthday "Not set" is an assumption.** The editor treats a birthday of 0 as not set, which is our
  reading of the file format rather than something checked against a console.
- **No PNID import.** Pretendo's terms grant no third-party API access; see
  [`../mii/docs/pnid.md`](../mii/docs/pnid.md). Import a `.ffsd` instead.
- The Playwright flow against Atmosphere in a Box (sign in, create, reload, edit, delete). Component tests exist: `pnpm test`. `pnpm test:e2e` drives the editor in your installed Google Chrome (a throwaway profile, no browser download) to check the face-library picker end to end; it skips without Chrome or your `FFLResHigh.dat`.

## Develop

```sh
pnpm --filter @ewanc26/mii-web dev     # http://127.0.0.1:5178/mii/
pnpm --filter @ewanc26/mii-web test    # editor logic, under node
pnpm --filter @ewanc26/mii-web type-check
```

Signing in needs the account's PDS reachable. For testing, use a throwaway account on
[Atmosphere in a Box](../../CONTRIBUTING.md#test-pds-writes-in-atmosphere-in-a-box), never a
real one.

## Deploying (maintainer)

- Create the Vercel project `pkgs-mii-web` (config in `vercel.json`).
- Add a `/mii` rewrite to it in `croft-click/vercel.json`, as for geode.
- The shared OAuth client (`croft-click/static/client-metadata.json`) now lists
  `https://croft.click/mii/editor` and the `click.croft.mii.*` repo scopes; it must be deployed
  before sign-in works in production.
- Publish the lexicons (`../mii/docs/lexicon-publishing.md`).

## Trademark

“Mii”, “Wii”, and “Wii U” are trademarks of Nintendo. This is an unofficial project, not
affiliated with or endorsed by Nintendo, and it includes no Nintendo code or assets.
“AT Protocol” and “atproto” are trademarks of Bluesky Social PBC, which does not endorse it
either. See this repository's [TRADEMARKS.md](../../TRADEMARKS.md).
