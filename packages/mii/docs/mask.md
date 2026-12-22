# The head: face mask, face texture and meshes (measured)

How `maskQuads`, `composeMask`, `composeFace`, `headParts` and `buildHead` got their numbers, and
how closely they match. This replaces the 2D fits in [placement.md](placement.md), which measured
features on a finished picture and so mixed up the layout with the face's shape and the camera.

## Reference and method

The reference is a local copy of FFL-Testing drawing from the maintainer's own `FFLResHigh.dat`.
FFL-Testing is a reimplementation of Nintendo's library, **not Nintendo's own program**, so a match
here means "matches FFL-Testing". Nothing has been compared with a console.

It can export glTF, which holds the finished mask texture, the face texture, every mesh in place and
the material colours. Each number was solved by changing one field at a time and fitting textures
(sub-pixel) or vertices (exactly). Its source was read in one place, to find out why soft edges came
out thin; no code was copied. No textures, meshes or renders are in this repository.

One build option, `FFL_NO_DRAW_MASK_ALPHA_VALUES`, was on in that copy and is documented there as
"Not default FFL behavior". It was turned off for the comparisons below.

## The mask

A square, 64 units across. From the bottom: mole, eyes, eyebrows, mouth, mustache.

- Size factor `0.5 + 0.2 * scale`; height is also multiplied by `0.64 + 0.12 * yScale`.
- One step of any vertical position is 1.07625 units; one of spacing is 0.88984.
- An eye or eyebrow hinges on the middle of its **inner edge**, which is on the centre line at spacing 0. It turns by 11.25 degrees a step in
  square space, and the result is then stretched vertically by 1.0432. This stretch and hinge are what
  the 2D fits saw as unexplained interactions between rotation, scale and thickness.
- Every eye and eyebrow style has a resting angle, a whole number of steps (`EYE_REST`, `EYEBROW_REST`).
- Eyes and mouths add up one colour per texture channel. Eyes: red is eyeshadow (style 20 only), green
  the white, blue the iris. Mouths: red is the lower lip, green the upper lip, blue the teeth.
- Colour runs from the top feature down, each filling in where those above are not opaque. Opacity is
  the sum of the squares of each feature's own.
- Where the two eyes overlap, the one on the left of the picture is on top.
- A pixel is drawn when its centre is inside the feature. Textures drawn small are read from
  half-size copies, as graphics hardware does.

Against 1,000 random Wii U Miis at 512 pixels, the share of drawn pixels more than 48/255 out was
0% for at least 99% of them and 0.03% at worst. An earlier version averaged the full-size texture instead,
which gave 0.17% at the median and 3.05% at worst and made some sizes come out 1-2% small.

## The face texture

256 x 512, one half of the face, mirrored by the mesh's coordinates. Skin, then makeup (its texture is
already coloured), wrinkles (black), then beard styles 4 and 5 (hair colour). Plain faces have none.
Over 300 random Miis no channel differed by more than 1/255.

## The meshes

| Part | Slot | Placement |
|---|---|---|
| beard 1-3 | 3 + style | per face shape |
| cap | 7 + hair style | raised with the face; only some styles have one |
| face | 271 + shape | as stored |
| glasses | 283 | size `0.4 + 0.15 * scale` (not depth), y `46 - 1.5 * yPosition`, z 28 |
| mask | 284 + shape | as stored |
| nose line, nose | 296, 314 + style | size `0.4 + 0.175 * scale`, y `36.5 - 1.5 * yPosition`, z 26 |
| hair, forehead | 332, 596 + style | raised with the face; `flip` mirrors x |

`FACES` lists how far each face shape raises these parts. Over 1,000 random Miis (7,254 meshes, 1.2
million vertices) the same meshes were present and the largest difference was 0.000008 units.

## Not done

Expressions other than the normal one. The Wii's own renderer has not been looked at. For the camera
and light, see [picture.md](picture.md).
