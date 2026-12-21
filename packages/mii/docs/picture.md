# The finished picture: camera and light (measured)

How `drawHead` turns the parts described in [mask.md](mask.md) into a picture, where its numbers
came from, and how closely it matches.

## Reference and method

The reference is again a local copy of FFL-Testing, a reimplementation of Nintendo's library and
**not Nintendo's own program**. Nothing has been compared with a console.

- **Camera, layering and blending** follow the settings in FFL-Testing's own code.
- **Lighting** was measured. The reference's shader file turned out to carry a Nintendo copyright
  notice. Its opening had been displayed by then: some constant names and one short function, the
  strand highlight for hair, which is Kajiya and Kay's published formula. Nothing after that was
  read, and no code was copied. The same head was drawn in every colour, which separates light that
  takes on a part's colour from light added on top. Published lighting formulas were then fitted to
  each part until the remainder was only rounding.

## Camera

Both look straight at the head from the front, with a square picture. `turn` moves the camera round
a point at its own height on the head's centre line. The light moves with it.

| | Distance | Height | Field of view |
|---|---|---|---|
| `CAMERAS.face` | 57.553 / 0.14 | 4.805 / 0.14 | 15 degrees |
| `CAMERAS.icon` | 600 | 34.5 | 2 atan(43.2 / 500) |

## Drawing order

Solid parts first, nearest wins. Then the mask, nose line and glasses, blended on and hidden by
anything nearer. Only the glasses are drawn from both sides. The opacity of the picture gains the
square of each see-through part's own.

Textures repeat as mirror images and are read between texels. Where the face library stores smaller
copies of a texture, the two nearest in size are mixed; where it stores one size (glasses, nose
lines), that is always used. The copies here are averaged from the full size, not read from the file.

## Light

One light, 30 degrees to the picture's left and 25 up. For each point:

    colour * (ambient + diffuse * max(0.1, facing the light)) + highlight + edge

- **Highlight:** the light's reflection seen from the camera, to a power (Phong). On hair it follows
  the strands instead (Kajiya and Kay, 1989). The strand direction is averaged between corners and
  left short where strands part ways, which spreads the highlight at the crown.
- **Edge:** `0.3 * (1 - |normal z|)^2`, a glow round the outline.

| Part | Ambient (red; green and blue) | Diffuse | Highlight | Power |
|---|---|---|---|---|
| face, forehead | 0.6205; 0.5475 | 0.45 | 0.21 | 1.2 |
| nose | 0.657; 0.6205 | 0.45 | 0.154 | 1.5 |
| hair | 0.73 | 0.42 | 0.245 | 10 |
| hat | 0.5475 | 0.4325 | 0.21 | 1.5 |
| beard, mask, nose line, glasses | 0.73 | 0.42 | none | |

Each vertex carries four weights (`surface`): how far hair's highlight ignores the strands, the
strength of the highlight, one whose use is unknown, and the strength of the edge glow.

## Results

At 512 pixels, against random Wii U Miis. "Visibly off" is more than 48/255 in any channel.

| Picture | Miis | Pixels visibly off, median / worst | Pixels more than 8/255 off, worst |
|---|---|---|---|
| `face`, lit | 1,000 | 0% / 0.008% | 0.21% |
| `icon`, lit | 500 | 0% / 0.002% | 0.14% |
| `face`, unlit | 300 | 0% / 0.005% | 0.26% |
| `face`, lit, random turn (any yaw, pitch up to 60) | 500 | 0% / 0.004% | 0.12% |

## Not done

The body, expressions other than the normal one, and smoothing of jagged outlines
(the reference does none either).

The body's meshes are not in the face library, so drawing one would need another file. The Wii's own renderer has not been looked at.
