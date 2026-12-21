// Per-style vertical correction (frame px) for eye textures, from the coverage set of valid Miis:
// the median residual per style (measured minus model, rotation/scale term already applied),
// negated so that adding it moves the eye onto the measured row. Styles with fewer than five
// tracked cases are not listed and get 0. Held-out check: median error 0.9 px -> 0.0 px.
// See docs/placement.md.
export const EYE_STYLE_CORRECTION: Readonly<Record<number, number>> = {
  0: 3.1,
  2: 0.9,
  4: 6.4,
  8: 8.6,
  12: 1.1,
  16: -0.4,
  20: 2.2,
  24: 4.6,
  28: 2.2,
  32: 1.5,
  36: 1.5,
  40: 4.8,
  44: 5.7,
  48: 3.7,
  52: 3.8,
};
