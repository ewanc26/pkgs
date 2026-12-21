// Per-style vertical correction (frame px) for eye textures, from an early coverage set. It came
// from a set that was almost all one base Mii at one rotation and scale, so it is NOT validated.
// A held-out check on a larger, valid set found no gain, with or without the faceline correction.
// Kept for now; it should be removed or re-fitted. See docs/placement.md.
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
