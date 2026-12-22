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
| 9 | 0, 1 or 2; possibly the pixel format or a tiling selector, not established |
| 10-11 | zero in everything seen |

The pixel data is **Wii U GX2 tiled** data. For the one texture that is plain 8 bits per pixel
(index 1, 256x512, an opaque-looking mask) the "2D thin1" layout described in the public GX2
tiling documentation (8x8 micro tiles, 4x2 macro tiles, 8 streams interleaved in 256-byte
chunks, swizzle 0) turns the raw bytes into a clean image (checked by eye and by a test that
requires the result to be several times smoother than the raw bytes). `detile2dThin1` in
`src/render/detile.ts` implements that; it handles only the first mip level.

Not established: the pixel formats of the other 198 textures (their sizes do not all fit one
byte per pixel; some look block-compressed or padded to a wider pitch), the pitch alignment rule
for odd widths such as 76, 88 or 114, the swizzle value, and the tile mode of surfaces smaller
than a macro tile (those use a simpler 1D layout per the same documentation).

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

Working out the pixel formats of the other textures, pitch rules, small-surface (1D) tiling, the vertex/index layout of shapes, which
texture and shape each part ID refers to, how the face layers are composed, and everything
about rendering and GLB export. Each is a separate piece of reverse engineering with no
documentation to cite.
