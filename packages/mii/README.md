# @ewanc26/mii

Parse, validate, convert and build **Wii** and **Wii U** era Mii data, and store characters
as records on an AT Protocol account. TypeScript, ESM, Node 24, browser-safe core (no Node
APIs in the codecs).

```ts
import { parseRcd, parseFfsd, buildFfsd, convert } from '@ewanc26/mii';

const parsed = parseRcd(bytes); // Result<Mii>: never throws
if (parsed.ok) {
	const up = convert(parsed.value, 'wiiu'); // { bytes, mii, lossy, assumptions }
}
```

## Formats

| Format | Size | Generation | Notes |
|---|---|---|---|
| Wii RCD | 74 B | `wii` | big-endian bitfields, UTF-16BE names |
| FFSD (StoreData) | 96 B | `wiiu` | little-endian, UTF-16LE, CRC16 at 0x5E |

Layouts, ranges, the editor-grid ID mapping and every unverified point are in
[docs/formats.md](docs/formats.md), with sources. Parsing is strict by default
(`{ strict: false }` keeps CRC and range problems as warnings). `build(parse(x))` is
byte-identical for valid input; uninterpreted bits are carried in `mii.unknown`.

## Conversion

`convert(mii, to)` returns `{ bytes, mii, lossy, assumptions }`.

- Built files get an ordinary (non-special) Mii ID generated at build time; see docs/formats.md section 8. No file has been tried on a console.
- Wii -> Wii U fills the Wii U-only fields (y-scales, wrinkles, makeup) with neutral values.
- Wii U -> Wii lists every field it cannot keep (`lossy`), including values above the Wii's
  range, which are replaced by the field's minimum.
- **Not lossless for every Mii:** a non-zero Wii facial feature has no Wii U equivalent and is dropped (reported in `lossy`).
- **Not yet verified:** the formats are assumed to share numeric style IDs. That
  held for the one Mii we compared (and facial-hair colour differed between that Mii's two
  files, so palettes may not map one to one). The assumption is returned in `assumptions`;
  a non-zero Wii facial feature has no known Wii U equivalent and is reported as lossy.
- Mii ID, system ID and creator MAC are never carried across formats.

## AT Protocol

Lexicons `click.croft.mii.{defs,character,current}` live in `lexicons/`; types in
`src/lexicons` are generated (`pnpm lex`), not written by hand. `toRecord`/`fromRecord`
validate against the generated schema **and** the declared generation's own ranges and style
IDs (the lexicon alone cannot express the Wii/Wii U difference). `publish`, `update`, `list`,
`get`, `remove` and `setCurrent` work through a small `Transport`; `createTransport(session)`
builds one from an OAuth session using the same `@atproto/lex` client as the other pkgs tools.

**Privacy.** Records never contain the Mii ID, system ID or creator MAC unless you pass
`includeIdentity: true`, and never the original bytes (which contain them) unless you pass
`includeSourceBytes`. `stripIdentity(mii)` returns a copy without them. The web editor is
meant to use the defaults.

See [docs/lexicon-publishing.md](docs/lexicon-publishing.md) for what the maintainer must do
to publish the schemas.

## What contacts third-party servers

Only the AT Protocol calls you make through a session you supply (your own PDS). Nothing
else. No Pretendo or Nintendo server is contacted.

## Status

Done: Phases 0-3 (formats research, model, codecs, conversion, lexicons, record helpers) and the web editor in `packages/mii-web`.

Not done:

- **PNID import.** No sanctioned route could be confirmed; see [docs/pnid.md](docs/pnid.md).
  Import a `.ffsd` instead.
- **Local renderer** (`@ewanc26/mii/render`). It draws heads, not bodies: `readArchive`,
  `inflateRecord` and `textureTrailer` read the container of a face library the user supplies
  (tables, zlib entries, texture dimensions), from empirical notes in [docs/ffra.md](docs/ffra.md).
  `decodeTexture` returns the first mip level of any texture (1, 2 or 4 bytes per pixel, checked
  against all four of the maintainer's archives and by eye on several). `parseShape` reads a mesh record (positions, normals, uvs, colours, triangle indices), and `textureIndex` maps an eye, eyebrow, nose, mouth, wrinkle, makeup, glasses or mustache style to its texture. `colourLayers` and `tintMask` colour a feature texture with colours the caller supplies. `featureScale` and `featureOriginY` give where an eye, eyebrow or mouth texture lands in a frontal 512 px render (fitted to reference renders; see [docs/placement.md](docs/placement.md), which also says what is not established). `composeMask`, `composeFace` and `buildHead` give the finished face textures and every head mesh in place, matched against a local reference (see [docs/mask.md](docs/mask.md)). `drawHead` gives a finished, lit picture of the head from any side (see [docs/picture.md](docs/picture.md)), in any of 19 expressions (`EXPRESSIONS`; see [docs/expressions.md](docs/expressions.md)). Remaining: the body,
  GLB export and the three.js layer. Nintendo textures and meshes are never
  bundled; the renderer works only on an archive from the user's own console.
- Wii RCD style-ID <-> editor-grid mapping (only the Wii U table is documented).
- Wiimote `RNCD` block slot layout and the QR payload (AES-CCM).

## Testing

`pnpm test` builds and runs the suite. Local-fixture tests read a folder of the maintainer's
own Miis (`MII_FIXTURES`) and are skipped when it is absent; those files are never committed.

## Trademark

“Mii”, “Wii”, and “Wii U” are trademarks of Nintendo. This is an unofficial project, not
affiliated with or endorsed by Nintendo, and it includes no Nintendo code or assets.
“AT Protocol” and “atproto” are trademarks of Bluesky Social PBC, which does not endorse it
either. See this repository's [TRADEMARKS.md](../../TRADEMARKS.md).
