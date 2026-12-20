# Where feature textures land on the face (fitted, partly established)

`src/render/placement.ts` holds a small model of where an eye, eyebrow or mouth texture is
drawn. It is **fitted to reference renders**, not taken from any documentation or code.

## Method

- **Corpus.** 50 Miis from the community archive [MiiDataFiles](https://github.com/HEYimHeroic/MiiDataFiles)
  (Wii U / 3DS `.ffsd` and `.cfsd` files, excluding its folder of leaked data), chosen to cover many eye,
  eyebrow, nose and mouth styles and, for the second batch, default eye and eyebrow rotation. The files and the
  renders below were kept in a temporary folder and are **not committed**. The maintainer's own Mii was never
  sent anywhere.
- **Reference renders.** One `GET /miis/image.png` request per Mii to the public
  [Mii Renderer (REAL)](https://mii-unsecure.ariankordi.net/) service, which publishes its API as a Swagger
  document, with `type=face`, `drawStageMode=mask_only` (only the face-feature layer), `expression=normal`,
  `width=512` and `shaderType=wiiu`. Only that render endpoint was used: none of the lookups of other people's
  Miis (by NNID, Cemu code or Miitomo player ID). 50 requests, one at a time, two seconds apart, with a
  descriptive User-Agent, stopping on any error. The service states no rate limit or terms; the maintainer
  authorised the pull.
- **Measurement.** For each feature, the box of visible ink in the render was compared with the box of the
  decoded texture, to get a size ratio and the frame position of the texture's own centre.

## Results (frame is the 512-pixel render)

Size, texture pixels to frame pixels, for `scale` 1-8 (eyes and mouths; eyebrows are half):
about 0.70, 0.90, 1.09, 1.29, 1.49, 1.69, 1.91, 2.07, that is `0.5 + 0.2 * scale`.

Vertical position of a texture's centre, as a line in `yPosition`:

| Feature | y = a + b * yPosition | Largest residual | Miis |
|---|---|---|---|
| mouth | 233.67 + 8.646 | 1.13 px | 32 |
| eyes | 146.92 + 8.618 | 0.58 px | 12 |
| eyebrows | 131.39 + 8.612 | 0.40 px | 13 |

The three slopes agree (about 8.6 pixels per step). Mouths are centred on x = 256, and the two eyes and the
two eyebrows are symmetric about it (the measured centre of each pair was 256.0 in every case).

## Not established

- **Horizontal spacing of the eyes and eyebrows (`xSpacing`).** With the texture offset corrected, five Miis
  at `xSpacing` 2 agree to 0.3 px, but at 3, 4 and 5 the values fall in two clusters about 8 px apart that do
  not follow `xSpacing`, so something else is involved. Every eyebrow in the corpus had `xSpacing` 2, so
  nothing was fitted for them. No function is provided.
- **`yScale`.** Only a handful of rows had a non-default value; they suggest about +13% height per step above
  3, not enough to fit.
- **Rotation**, which changes a feature's box; only default-rotation Miis were used.
- **Range.** `yPosition` was fitted on 7-15 only (a couple of points at 16 were bad isolations, not used);
  other values are extrapolated.
- That the frame here is a projection of the face mask onto a curved head, not texture space.

The fits are therefore good for building a frontal 2D preview at 512 px, and nothing more.
