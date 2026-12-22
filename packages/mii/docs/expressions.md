# Expressions

`maskQuads(mii, expression)`, `composeMask(archive, mii, size, expression)` and
`drawHead(archive, mii, { expression })` draw any of 19 expressions, listed in `EXPRESSIONS`
(`src/data/expressions.ts`). Index 0 is the Mii as made.

## How this was found

By comparison only, against the local reference renderer (FFL-Testing, a reimplementation; not
compared with a console). For each expression its face mask was drawn for a few Miis. Then each
eye, eyebrow and mouth was redrawn by us under every texture slot, rotation and position, and the
closest match kept. No code was read for this.

## What an expression does

- **Swapped textures.** Smile uses eye slot 195 and surprise slot 196, the two spare eye slots.
  Blink uses eye style 26 and winks eye style 47. The open mouth is the spare mouth slot 292.
  Anger uses mouth style 10, sorrow and frustrated style 12, and the grinning winks style 19.
  Colours, sizes and positions stay the Mii's own.
- **Turns.** Anger adds two rotation steps to both eyes and both eyebrows; sorrow takes two away.
- **Swapped-in eyes.** Each eye style has a built-in tilt of 0 or 1 steps (`EYE_REST`). Smile and
  surprise eyes add it once more; blink and wink eyes add it less one step. In a wink, the open
  eye is tilted the same way.
- **Clamping.** All of these change the rotation setting itself, which is then held within its
  range (eyes 0-7, eyebrows 0-11) before the built-in tilt is added. Without the clamp, Miis at
  the ends of the range came out up to 64% wrong.
- **Surprise** raises the eyebrows by two position steps.
- Expressions 6-11 are 0-5 with the open mouth; 12-17 are winks (left, then right of the picture)
  with the Mii's mouth, the open mouth and the grin; 18 is both eyes shut as in a wink, with mouth 12.

## Checks

- Face masks, 1,140 random Miis, 60 per expression: worst 0.02% of pixels more than 48/255 off.
- Lit close-up pictures, 190 random Miis across all expressions: worst 0.005% visibly off.
