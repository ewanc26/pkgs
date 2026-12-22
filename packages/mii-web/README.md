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
- Colour pickers limited to each format's valid palette indices (shown as numbers: the palette
  colours aren't documented anywhere we may use).
- List, create, edit, duplicate and delete Miis; mark one as "my Mii".
- Import and export `.rcd` (Wii) and `.ffsd` (Wii U). Identity fields in an imported file
  (Mii ID, system ID, creator MAC) are dropped and never written to a record.

## What it does not do yet

- **No rendered preview.** The picture is a placeholder sketch. A real render needs the face
  library (`FFLResHigh.dat`) from your own console; that reader (`@ewanc26/mii/render`) isn't
  built. When it is, the file will stay in your browser (memory or local storage) and never
  go to a server or a PDS. Nintendo textures and models are never bundled or uploaded.
  PNG/GLB export, expressions and camera presets depend on it.
- **No PNID import.** Pretendo's terms grant no third-party API access; see
  [`../mii/docs/pnid.md`](../mii/docs/pnid.md). Import a `.ffsd` instead.
- Component tests and the Playwright flow against Atmosphere in a Box.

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
