# Changelog

## 0.1.0 (unreleased)

- Wii RCD (74 B) and Wii U FFSD (96 B) codecs: strict and lenient parsing, structured errors, CRC16, range and style-ID validation, byte-identical rebuilds.
- Shared bitfield helper (`readField`, `writeField`) with exhaustive tests.
- Wii <-> Wii U conversion that reports lossy fields and its unverified assumptions.
- `click.croft.mii.{defs,character,current}` lexicons, generated types, `toRecord`/`fromRecord`, and `publish`/`update`/`list`/`get`/`remove`/`setCurrent`.
- Identity fields (Mii ID, system ID, creator MAC) are never written to a record unless the caller opts in.
- `@ewanc26/mii/render`: a reader for the FFRA face-library container (record tables, zlib entries, texture dimensions) with tests that skip without the user's own archive; `detile2dThin1` for GX2 2D thin1 surfaces; `textureLayout`, `decodeTexture` and `toRgba` for the first mip level of any texture (element size from trailer byte 9, rows padded to 128 bytes, height to 16); `parseShape` for mesh records (positions, 10-10-10-2 normals, uvs, colours, u16 triangle lists); `textureIndex` for the part-style to texture-slot mapping; `featureScale` and `featureOriginY` (fitted placement of eyes, eyebrows and mouths in a frontal render); `colourLayers` and `tintMask` to colour feature textures (eye channel roles checked against a reference render); findings in docs/ffra.md.
- Not included yet: PNID import and the rest of the renderer (see README, "Status"). The web editor is the separate `@ewanc26/mii-web` package.
