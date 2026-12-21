# The FFRA face-library archive (empirical notes)

No public format documentation exists (see `formats.md` section 6). Everything below was
**observed in the maintainer's own `FFLResHigh.dat`, `FFLResMiddle.dat` and
`FFLResMiddleLG.dat`** with throwaway scripts that read bytes only. No FFL source, decompilation
or third-party extractor code was read. "Verified" means checked on all four archives by a
test in `src/tests/archive.test.ts` (skipped when the archives are absent); "inferred" means
consistent with the data but not proven.

## Container (verified)

All integers big-endian.

| Offset | Contents |
|---|---|
| 0x00 | magic `FFRA` |
| 0x04 | u32 `0x00070000` ("version 7"), identical in all four files |
| 0x08 | u32, differs between archives (High `0xcc29`, Middle and MiddleLG `0x28d1`); meaning unknown |
| 0x0C | u32 larger than the file (High `0x00cbbde0`); the sum of the records' uncompressed sizes is 13,158,062 in High, so this is not exactly that total; meaning unknown |
| 0x10-0x3F | unknown (a short list of u32 values that also occur as record fields) |
| 0x40 | **317 texture records** of 16 bytes, to 0x1410 |
| 0x1410 | **857 shape records** of 16 bytes, to 0x49A0 |

Both counts match the 317 textures and 857 meshes published for these files.

Record: `u32 offset`, `u32 uncompressedSize`, `u32 compressedSize`, `u32 tag`. The data at
`offset` is a **zlib stream** (header `58 47`, window 32 KiB), `compressedSize` bytes long.
Streams are laid out back to back, each padded to 64 bytes. A record with `compressedSize` 0 is
an empty slot: in High, 199 of 317 texture slots and 586 of 857 shape slots are used. `tag`
takes a few values (`0x03050700` and `0x0b110906` for textures); meaning unknown.

Textures: all 199 present records inflate to exactly `uncompressedSize` (verified).

Shapes: 583 of the 586 present records inflate to exactly `uncompressedSize`. The three that do
not are **records 0, 1 and 2**, whose bytes are not zlib streams (inferred: the table starts a
few records later, or those entries are a different kind of record). Left unexplained.

## Texture data (partly verified)

Each inflated texture ends in a 12-byte trailer, all big-endian:

| Bytes | Meaning |
|---|---|
| 0-3 | byte size of the first mip level; for example 256x512 at 1 byte per pixel gives `0x20000`; 0 when there is only one level (inferred, holds for all 199 textures) |
| 4-5 | width |
| 6-7 | height |
| 8 | **mip count** (inferred: it is 1 exactly when byte 0-3 is 0, for all 199 textures). An earlier version of these notes called this a pixel format code; that was wrong |
| 9 | **element size**: 0 = 1 byte per pixel, 1 = 2 bytes, 2 = 4 bytes (see below) |
| 10-11 | zero in everything seen |

The pixel data is **Wii U GX2 tiled** data. For the one texture that is plain 8 bits per pixel
(index 1, 256x512, an opaque-looking mask) the "2D thin1" layout described in the public GX2
tiling documentation (8x8 micro tiles, 4x2 macro tiles, 8 streams interleaved in 256-byte
chunks, swizzle 0) turns the raw bytes into a clean image (checked by eye and by a test that
requires the result to be several times smoother than the raw bytes). `detile2dThin1` in
`src/render/detile.ts` implements that; it handles only the first mip level.

### Element size and padding (verified on all four archives)

For every texture that is not a placeholder, the stored size of the first mip level equals
`pitch * paddedHeight * bytesPerElement`, where

- `bytesPerElement` comes from trailer byte 9 as above,
- `pitch` is the width rounded up so that a row is a multiple of 128 bytes, and
- `paddedHeight` is the height rounded up to a multiple of 16.

This holds for 180 of the 199 present textures in each of FFLResHigh, FFLResMiddle,
FFLResHighLG and FFLResMiddleLG (the test `texture.test.ts` checks it when the archives are
present). The other 19 are 8x8, 256-byte stand-ins for unused slots, which are four bytes
per pixel and unpadded whatever byte 9 says. Examples: 96x96 at 1 byte is stored as 128x96;
144x128 as 256x128; 128x114 as 128x128; 76x64 and 88x64 at 4 bytes as 96x64.

Pictures checked by eye after de-tiling with that layout (`detile2dThin1` with `pitch` and
`paddedHeight`): a 96x192 four-byte texture (a skin-coloured face shape), a 128x114 one-byte
texture (a mask), a 128x128 two-byte texture (a glasses frame), and 76x64 and 88x64
four-byte textures (eyes and a mouth drawn in red, green and blue channels, which look like
recolouring masks). Two-byte textures are shown as (value, alpha); that channel reading is a
guess. `decodeTexture` in `src/render/texture.ts` returns the first level as tightly packed
pixels. Because those masks are flat colour with hard edges, a smoothness ratio cannot prove
the layout, so the automated test only requires that de-tiling reduces the number of sharp
steps; the confirmation is the visual check above.

Not established: where the second and later mip levels start (the bytes after the first level do
not fit consecutive padded levels, so small levels probably use another layout or a tail
packing), the swizzle value for anything but 0, whether any texture uses a tile mode other than
2D thin1, and what the channels of the multi-channel masks mean.

## Shape (mesh) records (verified on FFLResHigh)

Each inflated shape record is laid out as below; integers and floats are big-endian.

| Offset | Contents |
|---|---|
| 0x00 | six u32 buffer offsets: positions, normals, uvs, attribute 3, colours, indices |
| 0x18 | six u32 sizes: bytes of positions, normals, uvs, attribute 3 and colours, then the **number** of u16 indices |
| 0x30 | six f32 bounding box: min x, y, z then max x, y, z |
| 0x48 | the buffers, back to back in the order positions, uvs, normals, attribute 3, colours, indices |

- **Positions:** 16 bytes per vertex, three f32 and a zero word. The vertex count is the position size divided by 16.
- **Normals:** 4 bytes per vertex, three signed 10-bit components (bits 0-9, 10-19, 20-29) divided by 511. The mean length error over all of FFLResHigh is 0.0005, against 0.19 when the same bytes are read as signed bytes, so this layout is right.
- **UVs:** two f32 per vertex, in 263 shapes absent (size 0). Most values are in 0-1; some shapes go outside it.
- **Attribute 3:** absent or 4 bytes per vertex (262 of 582 shapes, all hair): the direction the strands run, as three signed bytes divided by 127, then 127. On the hair shape checked its mean length is 0.99993 and it is at right angles to the normal to 0.002. An earlier version of these notes said it was not a unit vector; that was wrong.
- **Colours:** 4 bytes, either stored once for the whole shape (329 shapes) or once per vertex (253). Not a colour: weights for the light (see picture.md). They vary only on hair.
- **Indices:** u16, a triangle list reaching the end of the record exactly. All 252,221 triangles in the 582 non-empty shapes are non-degenerate and every index is below the vertex count.

Checks over the 583 readable shapes: 579 have a header bounding box equal to the box of the
positions to 1e-3, and the other 3 non-empty ones differ by at most 0.12 (a looser box). One
shape (362) is an empty 144-byte mesh with every offset 0x90. A plot of the vertices of four
large shapes (front and side) shows head and hair domes and a hair-strand mesh, so the
positions are not just self-consistent but look like the right geometry. The order of the
attributes in the header (normals before uvs) is the header's; the buffers themselves are
stored uvs first.

Not established: which texture and which part ID each shape belongs to,
and shapes 0-2, which are not zlib streams. `parseShape` in `src/render/shape.ts` implements
this layout and returns an error value, never throwing.

## Which texture belongs to which part (verified for textures, by eye on one Mii)

The 317 texture slots are laid out in runs of identical size, one run per part. A style's
texture is the run's first slot plus the style ID; for parts whose style 0 means "none" the run
starts at style 1.

| Part | Slots | Size, bytes per pixel | Style to slot |
|---|---|---|---|
| eyes | 135-196 (62) | 76x64, 4 | 135 + style (styles 0-59; two spare slots follow) |
| eyebrows | 197-221 | 144x128, 1 (slot 203 is 128x114) | 197 + style; style 23 lands on a placeholder |
| face wrinkles | 222-233 | 96x192, 1 | 221 + style, style 0 = none (slot 233 is a placeholder) |
| face makeup | 234-245 | 96x192, 4 | 233 + style, style 0 = none (slot 245 is a placeholder) |
| glasses | 246-254 | 128x128, 2 | 245 + style, style 0 = none (slot 254 is a placeholder) |
| mole | 255 | 32x32, 1 | one dot |
| mouth | 256-292 (37) | 88x64, 4 | 256 + style (styles 0-35; one spare slot follows) |
| mustache | 294-298 | 64x128, 1 | 293 + style, style 0 = none; the texture is one half, mirrored |
| nose | 299-316 (18) | 96x96, 1 | 299 + style |

Slots 0-2, 12, 29, 37, 49, 60, 64 and a few more hold the 8x8 placeholder or a single
unidentified texture; they are not mapped.

How this was checked: all four local archives have the same run layout, and every Wii U style ID
in `RANGES` resolves to a texture of the expected size in all of them (`parts.test.ts`). On top
of that, the maintainer's own Mii (eyes 27, eyebrows 0, nose 1, mouth 19, mustache 2) was
decoded and compared by eye with a reference render: the eye is an almond shape with colour-mask
channels, the eyebrow an arch, the nose a hooked line, the mouth a thin smile, and the mustache
one wing of a mirrored pair. That is one Mii, so the exact ordering inside a run (rather than
the run itself) is confirmed for those five styles only.

Not established: which shape each hair, face-shape, beard and glasses part uses (the meshes), what
the mustache's other half and the face-layer composition look like, why eyebrow style 23 has no
texture, and the use of the two spare eye slots and one spare mouth slot. Colours are not in
the textures; the masks carry colour channels that the renderer will have to tint.

## Channels are layers (eyes verified, others partly)

Four-byte feature textures are not finished colours. Over all of FFLResHigh:

- **Eyes (135-196):** 40 textures use green, blue and alpha, 13 use blue and alpha, 8 use alpha only, one also uses red. Red is zero in nearly all of them.
- **Mouths (256-292):** alpha is always used; red and green appear in 7, blue and alpha in 6, alpha alone in 21, and a few mix all four.
- **Makeup (234-244):** red, green, blue and alpha are all used in different combinations.

For eyes the roles were read off the channels and checked against the maintainer's reference
render: **alpha** is the whole almond including its thick outline, **green** is the white of the
eye, and **blue** is the iris with the pupil cut out. Blend the iris colour through blue and white
through green over a dark base, with alpha as coverage, and the result has the reference's black
outline, white sclera, green iris and black pupil. `colourLayers` in `src/render/layers.ts` does
exactly that and takes the colours from the caller. Eyebrows, noses and mustaches are one-byte
masks and mouth 275 (and 21 others) is alpha only, so `tintMask` draws them in one colour.

Not established: what the red and green channels of the two-tone mouths and the makeup mean (red
and green look like lip and teeth or tongue, but that is a guess), and the palette colours, which
are not in these files. The compositor therefore never picks a palette colour.

## What FFLResMiddleLG.dat is (verified difference, purpose inferred)

`FFLResMiddleLG.dat` (1,489,600 bytes) is 768 bytes **smaller** than `FFLResMiddle.dat`
(1,490,368 bytes), with the same header and record tables otherwise. They differ in:

- 23 textures: same stated size, but different content (for example texture 37 differs in
  2,716 of 20,236 bytes; 60 in 140 of 2,828; 251-253 in hundreds of bytes). Their compressed
  streams differ in length, which shifts every later offset and explains the size gap.
- 2 shape records that inflate to identical content but were compressed differently.
- All other 176 textures and 582 shapes are identical after inflating.

So "LG" is a variant of the same face library with a few different textures. The guess that
it is a language variant is **unverified**; this data does not show which textures or why.

## Not done (Phase 4 remainder)

Mip levels after the first, attribute 3 of the shapes, which shape each mesh part uses, the face-layer composition, which
texture and shape each part ID refers to, how the face layers are composed, and everything
about rendering and GLB export. Each is a separate piece of reverse engineering with no
documentation to cite.
