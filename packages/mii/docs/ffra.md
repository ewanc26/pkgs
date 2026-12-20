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

| Bytes | Meaning (inferred) |
|---|---|
| 0-3 | byte size of the first mip level; for example 256x512 at 1 byte per pixel gives `0x20000`; 0 when there is only one level |
| 4-5 | width |
| 6-7 | height |
| 8 | format code (seen: 1, 4, 5, 6, 7); not mapped to pixel formats |
| 9-11 | not understood (`00 00 00`, `02 00 00`, `01 00 00`, `01 02 00`...) |

Evidence: an 8x8 texture is 268 bytes = 8*8*4 + 12; 175884 bytes = 256*512 + mip chain + 12.
The pixel data is **not** decoded: it is very likely Wii U GX2 tiled/swizzled data, which would
need a de-tiling step and a format table; neither is done.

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

Mapping format codes to pixel formats, GX2 de-tiling, the vertex/index layout of shapes, which
texture and shape each part ID refers to, how the face layers are composed, and everything
about rendering and GLB export. Each is a separate piece of reverse engineering with no
documentation to cite.
