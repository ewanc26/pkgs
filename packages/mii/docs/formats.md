# Mii formats (Wii and Wii U generation)

Phase 0 research for `@ewanc26/mii`. Every layout below cites where it came from, and
anything not yet verified is marked **UNVERIFIED**. No Nintendo, FFL, nn::mii or
third-party library code was read or used; the sources are format documentation only.

Sources (fetched 2026-12-20):

- **[WB]** WiiBrew, "Mii data" — <https://wiibrew.org/wiki/Mii_data>
- **[3B]** 3dbrew, "Mii" (revision 25499) — <https://www.3dbrew.org/wiki/Mii>
- **[PW]** Pretendo Nintendo Wiki, "Mii Data (Wii U)" — <https://github.com/PretendoNetwork/nintendo-wiki-gh-pages/blob/main/docs/wiiu/mii-data.md> (the wiki's Markdown source; rendered at nintendo-wiki.pretendo.network/docs/wiiu/mii-data)
- **[FIX]** the maintainer's own local fixtures (`Ewan.rcd`, `Ewan.ffsd`, `FFLResHigh.dat`).
  Used only to check the documentation against real bytes. Never committed.

## 1. Wii RCD, 74 bytes (0x4A) [WB]

Big-endian bitfields, packed from the most significant bit down, in the order WiiBrew's
struct lists them. Strings are UTF-16BE, 10 code units (20 bytes). WiiBrew does not say how
short names are padded; fixture `Ewan.rcd` is zero padded ([FIX]).

| Offset | Field (bits, MSB first) | Range / default |
|---|---|---|
| 0x00 u16 | invalid:1, isGirl:1, month:4, day:5, favColor:4, isFavorite:1 | favColor 0–11 |
| 0x02 | name[10] UTF-16BE | |
| 0x16 | height u8 | 0–127 |
| 0x17 | weight u8 | 0–127 |
| 0x18 | Mii ID, 4 bytes | see §3 |
| 0x1C | system ID, 4 bytes | systemID0 = Checksum8 of the first 3 MAC bytes; 1–3 = last 3 MAC bytes |
| 0x20 u16 | faceShape:3, skinColor:3, facialFeature:4, unknown:3, mingleOff:1, unknown:1, downloaded:1 | face 0–7, skin 0–5, feature 0–11 |
| 0x22 u16 | hairType:7, hairColor:3, hairPart:1, unknown:5 | hair 0–71 (non-sequential), colour 0–7 |
| 0x24 u32 | eyebrowType:5, unk:1, eyebrowRotation:4, unk:6, eyebrowColor:3, eyebrowSize:4, eyebrowVertPos:5, eyebrowHorizSpacing:4 | type 0–23; rot 0–11; colour 0–7; size 0–8 (4); y 3–18 (10); spacing 0–12 (2) |
| 0x28 u32 | eyeType:6, unk:2, eyeRotation:3, eyeVertPos:5, eyeColor:3, unk:1, eyeSize:3, eyeHorizSpacing:4, unk:5 | type 0–47; rot 0–7; y 0–18 (12); colour 0–5; size 0–7 (4); spacing 0–12 (2) |
| 0x2C u16 | noseType:4, noseSize:4, noseVertPos:5, unk:3 | type 0–11; size 0–8 (4); y 0–18 (9) |
| 0x2E u16 | lipType:5, lipColor:2, lipSize:4, lipVertPos:5 | type 0–23; colour 0–2; size 0–8 (4); y 0–18 (13) |
| 0x30 u16 | glassesType:4, glassesColor:3, unk:1, glassesSize:3, glassesVertPos:5 | type 0–8; colour 0–5; size 0–7 (4); y 0–20 (10) |
| 0x32 u16 | mustacheType:2, beardType:2, facialHairColor:3, mustacheSize:4, mustacheVertPos:5 | types 0–3; colour 0–7; size 0–8 (4); y 0–16 (10) |
| 0x34 u16 | moleOn:1, moleSize:4, moleVertPos:5, moleHorizPos:5, unk:1 | size 0–8 (4); y 0–30 (20); x 0–16 (2) |
| 0x36 | creatorName[10] UTF-16BE | |

Notes from [WB]: out-of-range feature or colour values (other than favourite colour) make the
Wii treat the Mii as invalid; the page marks the whole struct as work in progress. Hair,
eyebrow, eye, lip and nose types draw from a fixed valid list that is not in editor order
(WiiBrew gives no mapping; see §5 for what we can and cannot document).

The Wii has no eye/eyebrow/mouth y-scale, no wrinkles, no makeup, no per-part flip other than
hair part. These are the fields a Wii Mii "lacks" for conversion purposes.

### Wiimote block wrapper [WB]

Two 752-byte blocks from Wiimote address 0x0FCA: `"RNCD"` (4 bytes), a 2-byte parade bitmask,
Mii slots, and a trailing CRC16 over the preceding 750 bytes. If block 1's CRC fails, block 2
is used. WiiBrew does not state how the 750 bytes divide into slots (**UNVERIFIED**; a slot
layout is not implemented until it is verified).

### CRC16 [WB][3B]

Bitwise, MSB first, polynomial 0x1021, initial 0, no reflection, and the data is followed by
16 zero bits shifted through. Both pages give the same routine ("CRC-16/XMODEM" per [3B]).
Stored big-endian on Wii media; for FFSD see §2.

## 2. FFSD / CFLStoreData, 96 bytes (0x60) [3B]

Little-endian unless noted. `0x00–0x5B` Mii, `0x5C–0x5D` padding (zero), `0x5E–0x5F` CRC16
over the first 0x5E bytes. [3B] says the CRC algorithm is the same as for the Wii blocks.
The stored CRC is **big-endian** (verified against [FIX]: computed 0x8664, bytes `86 64`), even
though the rest of the structure is little-endian. [3B] does not state this.

Bit numbers are LSB-first within the little-endian value.

| Offset | Size | Contents |
|---|---|---|
| 0x00 | 1 | version, always 3 |
| 0x01 | 1 | b0 allow copying; b1 profanity flag; b2–3 region lock (0 none, 1 JPN, 2 USA, 3 EUR); b4–5 character set (0 JPN+USA+EUR, 1 CHN, 2 KOR, 3 TWN) |
| 0x02 | 1 | b0–3 page index; b4–7 slot index |
| 0x03 | 1 | b4–6 origin device (1 Wii, 2 DS, 3 3DS, 4 Wii U/Switch) |
| 0x04 | 8 | system ID |
| 0x0C | 4 | Mii ID, **big-endian** u32 (§3) |
| 0x10 | 6 | creator MAC |
| 0x16 | 2 | padding |
| 0x18 | 2 | b0 sex (1 = female); b1–4 month; b5–9 day; b10–13 favourite colour; b14 favourite |
| 0x1A | 20 | name, UTF-16LE (10 units; 0-terminated only when shorter) |
| 0x2E | 1+1 | height, weight (each 0–127). [3B] says "width & height"; [FIX] shows `68 45` in both `Ewan.rcd` (0x16–0x17, height then weight per [WB]) and `Ewan.ffsd`, so the order is height, weight (verified) |
| 0x30 | 1 | b0 disable sharing; b1–4 face shape; b5–7 skin colour |
| 0x31 | 1 | b0–3 wrinkles; b4–7 makeup |
| 0x32 | 1 | hair style |
| 0x33 | 1 | b0–2 hair colour; b3 flip hair |
| 0x34 | 4 | eye: b0–5 style, b6–8 colour, b9–12 scale, b13–15 y-scale, b16–20 rotation, b21–24 x-spacing, b25–29 y-position |
| 0x38 | 4 | eyebrow: b0–4 style, b5–7 colour, b8–11 scale, b12–14 y-scale, b16–19 rotation, b21–24 x-spacing, b25–29 y-position |
| 0x3C | 2 | nose: b0–4 style, b5–8 scale, b9–13 y-position |
| 0x3E | 2 | mouth: b0–5 style, b6–8 colour, b9–12 scale, b13–15 y-scale |
| 0x40 | 2 | b0–4 mouth y-position; b5–7 mustache style |
| 0x42 | 2 | b0–2 beard style; b3–5 facial-hair colour; b6–9 mustache scale; b10–14 mustache y-position |
| 0x44 | 2 | glasses: b0–3 style, b4–6 colour, b7–10 scale, b11–15 y-position |
| 0x46 | 2 | mole: b0 on, b1–4 scale, b5–9 x-position, b10–14 y-position |
| 0x48 | 20 | creator name, UTF-16LE |

This is the 3DS "CFLStoreData" structure, and **[PW] documents the Wii U's own `FFLStoreData` as the
same container**: 0x5C bytes of Mii data, 2 unknown bytes (0x5C), CRC-16 (0x5E), little-endian.
Its field table agrees with [3B] on every width and position it covers (face colour at bits
7-5 of the 0x30 word, mole fields at 0x46, mouth at 0x3E, etc.), with different names: its
"face type" is [3B]'s face shape, "face style" is wrinkles, "blush type" is makeup, "Local
only" is the sharing flag, "Size"/"Fatness" at 0x2E/0x2F are height/weight (matching our
fixture), and "Create ID" at 0xC (10 bytes) is the Mii ID plus the creator MAC. [PW] splits
the 0x34/0x38 words into 16-bit halves, which is the same bit layout read differently.
So "Wii U FFSD is byte-identical to 3DS StoreData" is now supported by two sources and the
fixture, not just the brief.

### Value ranges (from [3B] "Mii values", observed in the Mii Maker editor)

| Value | Range | Note |
|---|---|---|
| face shape | 0–11 | not in editor order |
| skin colour | 0–5 | |
| wrinkles, makeup | 0–11 | editor order |
| hair style | 0–0x83 (132 values) | not in editor order. [3B]'s table lists "00-84"; the editor grid has 132 entries, max 0x83 |
| hair colour | 0–7 | |
| eye style | 0–0x3B (60 values) | table text says 00-3C; grid has 60 entries |
| eye colour | 0–5 | |
| eye scale / y-scale | 0–7 / 0–6 | |
| eye rotation, x-spacing, y-position | 0–7, 0–12, 0–18 | |
| eyebrow style | 0–0x17 (24) | |
| eyebrow colour | 0–7 | |
| eyebrow scale / y-scale | 0–8 / 0–6 | |
| eyebrow rotation, x-spacing, y-position | 0–11, 0–12, 3–18 | minimum y is 3 |
| nose style | 0–0x11 (18) | |
| nose scale, y-position | 0–8, 0–18 | |
| mouth style | 0–0x23 (36) | |
| mouth colour | 0–4 | |
| mouth scale / y-scale | 0–8 / 0–6 | |
| mouth y-position | 0–18 | |
| mustache / beard style | 0–5 / 0–5 | editor order |
| facial-hair colour | 0–7 | |
| mustache scale, y-position | 0–8, 0–16 | |
| glasses style / colour | 0–8 / 0–5 | editor order |
| glasses scale, y-position | 0–7, 0–20 | |
| mole scale, x, y | 0–8, 0–16, 0–30 | |
| height, weight | 0–127 | |

"Wii U/3DS-only" parts are exactly the values above the Wii ranges in §1 (hair 72–131, eye
48–59, eyebrow 24 is equal, nose 12–17, mouth 24–35, mustache/beard 4–5, face 8–11), plus
y-scale, wrinkles and makeup, which the Wii has no field for. [3B] does not label parts as
"Wii U-only"; we derive this by comparing the two range tables. The Wii's nine glasses
(0–8) equal the 3DS range.

## 3. Mii ID, pants colour, identifying fields

- **Wii** [WB]: 32 bits = seconds since 2006-01-01 counted in 4-second units (29 bits) with 3
  flag bits on top: bit 31 clear = special (gold), bit 30 set = foreign (blue, uneditable),
  bit 29 set = marked for deletion. Pants: gold if bit 31 clear, else blue if foreign, else
  red if favourite, else black.
- **3DS/Wii U** [3B]: big-endian u32; bits 0–27 × 2 = seconds since 2010-01-01; bit 28 "always
  set?"; bit 29 temporary Mii; bit 30 DSi Mii; bit 31 clear = special. Gold overrides every
  other pants colour. Foreign: any Mii whose system ID differs from the console's, plus a
  fixed always-foreign ID range (the range itself is not given in the fetched text:
  **UNVERIFIED**). A special Mii cannot have sharing on.
- **Personally identifying** (stripped by default on import/export to a PDS): Mii ID, system
  ID, creator MAC, creator name. The Mii name is user-chosen and kept.

## 4. Style-ID → editor mapping [3B]

[3B] publishes a "Mapped Editor <-> Hex values" table: for each part, pages of 12 (3 columns
× 4 rows) listing the style ID shown at each grid position, row-major. It is machine-readable
as `src/data/editor-order.ts` and is the single source for the builder UI. Counts:
face 12 (1 page), hair 132 (11 pages), eyebrows 24 (2), eyes 60 (5), nose 18 (2: 12 + 6),
mouth 36 (3). The Wii RCD uses different non-sequential ID lists; **the Wii RCD ID↔grid
mapping is UNVERIFIED** (WiiBrew gives none). Until verified, Wii-generation editing exposes
Wii style IDs in numeric order and says so.

## 5. QR payload (0x70 bytes, AES-CCM) — out of scope for now

[3B] states the QR payload is 0x70 bytes: 0x5E Mii bytes, 2 pad, 2-byte CRC16, then a 16-byte
AES-CCM MAC (via a web search snippet; the fetched Mii page does not contain the QR section).
The key and nonce handling were not found in a source I may use, so QR import/export is **not
implemented** and not claimed.

## 6. FFRA face-library archive — UNVERIFIED

No public format documentation was found: jaames/mii-assets' README gives only the counts
(FFLResHigh and FFLResMiddle: 317 textures, 857 meshes); Kinnay's Nintendo-File-Formats has
no Mii/FFL page. The container layout would have to be established by examining the
maintainer's own `FFLResHigh.dat` bytes (header begins `FFRA`, version 7 per [FIX]). That is
Phase 4 and is not done.

## 7. Wii -> Wii U lossless / Wii U -> Wii lossy

What supports "Wii style IDs are a numeric prefix of Wii U IDs": in the 3dbrew editor grid
the Wii U-only styles fill exactly the trailing positions, and their IDs continue the Wii's
ranges: eyes page 5 holds 0x30-0x3b (Wii max 47 = 0x2f), mouth page 3 holds 0x18-0x23 (Wii max
23 = 0x17), nose page 2 holds 0x0c-0x11 (Wii max 11), face's third column is 8-11 (Wii max 7).
This is derived from two sources, not stated by either. Our one real Mii (`Ewan.rcd` and
`Ewan.ffsd`) agrees on every shared field except facial-hair colour (RCD 0, FFSD 3), so the
colour palettes are **not** shown to map one to one.

Therefore:

- Style IDs are converted by identity and `convert()` returns that as an `assumption`.
- **Unmet requirement:** the Wii's `face.feature` (0-11) has no documented Wii U equivalent
  (wrinkles/makeup). A non-zero value is dropped and reported in `lossy`, so Wii -> Wii U is
  **not** lossless for such Miis. It is lossless for Miis with feature 0.
- The Wii U-only y-scale values are set to 3 (the value in the maintainer's Mii; no source
  documents the default) and wrinkles/makeup to 0.

## 8. Defaults used when building a file

When a Mii carries no Mii ID (identity stripped, or converted), the builder generates an
ordinary one at build time (never stored in a record): top flag bits "normal", no deletion
mark, timestamp from the format's epoch (Wii: 4-second units since 2006; Wii U: 2-second units
since 2010, in the low 28 bits). A zero ID would be a *special* (gold-pants) Mii, and 3dbrew
says a special Mii with sharing on is invalid. Bit 28 is left clear: 3dbrew's "always set?" is
contradicted by `Ewan.ffsd` (ID `0x87d2d937`). Other FFSD defaults: version 3, origin device 4
(Wii U), copying and sharing off, system ID and MAC zero. System ID 0 means an imported file
shows as a foreign (blue-pants) Mii on a console, which cannot be edited there; that is
documented behaviour, not verified on hardware.
