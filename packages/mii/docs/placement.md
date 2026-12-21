# Where feature textures land on the face (fitted, partly established)

> **Superseded by [mask.md](mask.md)**, which measures the layout directly. Kept as a record; `featureOriginY`
> and the other helpers here are approximations.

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

- **Vertical errors that remain.** Where the model misses, the horizontal fit is already right (best shift dx
  is 0) and the leftover is vertical or a tilt. It is not explained by `scale` (many scale 2 Miis fit
  exactly), and a tilt fit against `rotation` was not monotonic, so rotation and `yScale` are still unmodelled.
- **`yScale`.** Only a handful of rows had a non-default value; they suggest about +13% height per step above
  3, not enough to fit.
- **Rotation**, which changes a feature's box; only default-rotation Miis were used.
- **Range.** `yPosition` was fitted on 7-15 only (a couple of points at 16 were bad isolations, not used);
  other values are extrapolated.
- That the frame here is a projection of the face mask onto a curved head, not texture space.

The fits are therefore good for building a frontal 2D preview at 512 px, and nothing more.

## Horizontal spacing (controlled experiment)

The corpus could not separate `xSpacing` from other differences between Miis, so one corpus Mii (eyes style 16,
eyebrows style 1, both scale 4) was rebuilt with our own builder, identity stripped, changing only `xSpacing`
(0, 1, 2, 3, 4, 5, 6, 8, 10, 12 for the eyes, and the same for the eyebrows) and rendered mask-only: 20
requests, one at a time, 2 s apart. The feature that moves was isolated by removing pixels that are inked in
every render of a series.

- Eyebrows: the distance between the two boxes' centres, halved, is 45.0, 52.0, 59.5, 66.5, 74.0, 81.0, 88.0,
  102.0, 116.5, 130.5 px, a line of 45.15 + 7.127 * xSpacing (largest residual 0.34 px).
- Eyes: 31.98 + 7.122 * xSpacing (largest residual 0.48 px).
- The right-hand copy is the **mirrored** texture for both (overlap with the mirrored texture 0.895 for
  eyebrows and 0.908 for eyes, against 0.093 and 0.283 unmirrored). The copies are therefore placed at
  `FACE_CENTRE_X -/+ featureOriginSpacing(...)`.
- A box centre is offset from the texture's own centre by `scale factor * texture offset` (eyebrow style 1:
  2.5 texture px, eyes style 16: 13.5). Removing that gives origin spacings of 46.78 and 49.53 px at
  `xSpacing` 0, and both equal `scale factor * texture width / 2`: the texture's inner edge sits on the centre
  line at `xSpacing` 0 and moves out by 7.125 px per step.

The first version of this model used those two constants directly. Checking against all 50 Miis showed it only
held at scale 4: fitting a symmetric spacing correction per Mii gave 0 at scale 4, about -7.7 per step below it
for eyes, and about -7.2 for eyebrows, which is exactly half a texture width per 0.2 (0.1) scale step. So the
anchor is the inner edge, not the centre, and `featureOriginSpacing(xSpacing, scaleFactor, textureWidth)` uses it.

## Checked against the whole corpus

For each of the 50 Miis, eyes, eyebrows and mouth were drawn from the stored textures with this model and
compared with the mask-only render. The score is precision: the share of drawn pixels that land on inked
pixels of the render. Features this module doesn't place (nose, glasses, mole, wrinkles, makeup, facial hair)
can't lower it, but a big blob would inflate it, so treat it as a sanity check and not a similarity score.

| Feature | Mean precision | Miis at 0.8 or more |
|---|---|---|
| Eyes | 0.81 | 34 of 50 |
| Eyebrows | 0.76 (style 23 skipped, it has no texture) | 33 of 49 |
| Mouth | 0.92 | 42 of 50 |

Before the correction, eyes were 21 of 50 and eyebrows 26 of 50. Drawing a face from these is therefore
approximate for about a third of the corpus.

## Displayed-frame calibration (this change)

The mask renders used for the fits above are not the displayed frame. Against displayed renders:

- Eyes: a controlled sweep of one Mii at yPosition 12-18 gives a steady offset of +19 to +20 px below the model, with a slope of 8.4 px per step against the model's 8.6. `at0` moves from 146.92 to 165.92.
- Eyebrows: the displayed-frame median offset is +20 px (normal-frame template fit, 13-26 rows, spread about 14 px, so this is the weaker of the two). `at0` moves from 131.39 to 151.39.
- Mouth: not re-measured. Its constant is unchanged (233.67). One displayed Mii (yPosition 13) sits about 16 px below the mouth row, so this is a known gap.

Checks: `pnpm test` in packages/mii passes 76/76, and the package build (tsc) passes. Visual check on two matched Miis: eye rows sit on the eyes, brow rows are close, and the mouth row is still off on one of them.

The horizontal spacing is unchanged. Its residuals against the mask frame are about 1 px.

Not yet done: a controlled measurement of brows and the mouth in the displayed frame, and a recheck of the precision numbers above against displayed renders.

## Mouth calibration and a caveat on the eyes

- Mouth: a controlled sweep of one Mii (yPosition 6 and 12, read by eye from displayed renders) gives an offset of about +15 px, with a slope of about 8.8 px per step, matching the model. `at0` moves from 233.67 to 249.17. A detector-based sweep was contaminated by the nose outline and was discarded.
- Eyes: the +19 px offset comes from the controlled base Mii. On another matched Mii (`m2`, with glasses) the displayed eyes are about +6 px below the model, so the calibrated row overshoots there by about 14 px. The eye offset is therefore Mii-dependent. The likely cause is the eye's own vertical scale, which the model ignores, but this has not been tested.

Next step: a controlled sweep varying the eye's yScale on one Mii, to see whether the offset follows it.

## Eye yScale sweep (displayed frame)

One Mii, yPosition 12, eye yScale 0-6. The eye's centre is on the calibrated row for yScale 0-3 (residual 0.3 to 1.0 px). At 4-6 the eyes grow taller and the tracker falls onto the brow row, so those steps were checked by eye: the centre moves by about 5 px at most. So yScale changes the eye's height, not its position, and is not the cause of the eye offset variation.

A second hypothesis, that the offset follows each texture's visible-box centre (`cy` in the fit file), is also rejected: the correlation is -0.23 for eyes and -0.12 for eyebrows.

The Mii-dependent eye offset (about +6 px on `m2`, about +19 px on the base Mii) is still unexplained. Next test: a controlled sweep of eye style on the base Mii at fixed yPosition, yScale and scale.

## Eye style sweep (displayed frame)

One Mii, yPosition 12, yScale 3, scale 4; eye style varied. The eye's visible centre relative to the calibrated row depends on style:

- style 2: +1.0 px; style 12: +6.8 px; style 20: +3.1 px; style 58: -2.8 px; style 50: -9.4 px; style 44: -13.9 px (checked by eye).
- styles 0, 7 and 33 read onto the brow row, so they have no valid reading yet.

So the calibrated eye row is right only for some styles. The offset is per style, about -14 to +7 px across the sampled styles. This explains the Mii-dependent eye offset. The fix is a per-style vertical correction, measured on displayed renders for all valid eye styles. It is not implemented, and the brow and mouth probably need the same.

## Per-style correction: generalisation test (reverted)

The per-style eye correction above was tested on six corpus Miis with their own eye styles and scales, using their displayed renders. The correction did not generalise: the spread was 6.8 px without it and 7.0 px with it, and the corrected mean was -6 px. Some Miis improved (style 2) and others got worse (style 42, style 18). The offset depends on more than the style: scale and the Mii's own settings matter too.

The table and the `featureOriginY` correction were therefore reverted. The eye row is back to the calibrated `at0` (165.92), which fits the base Mii and most corpus Miis to within about 7 px. A correct per-Mii eye model needs the scale and style together, measured across several scales, and is not yet done.

## Eye scale, rerun with a pupil tracker

Tracker: round dark blobs, eroded at radius 4 down to 1 until a left-right pair is found, matched to within 10 px. Measures the pupil pair's mean row. Residual is measured minus `featureOriginY('eyes', yPos)` (no style argument), yScale 3.

Base Mii (picked entry 0), yPosition 12:
- Style 2: scales 0, 1, 2, 4, 6 give residuals +0.14, +0.31, +0.28, +0.97, +0.81 px. Scale 0 was checked by eye against the model row.
- Style 12: scales 0, 1 give +2.6, +3.4 px. Scales 2-6 (earlier runs) give about +5 to +9 px. So the style-12 offset grows with scale. This is the first sign that the eye offset depends on scale and style together.

Second Mii (picked entry 4):
- Style 2, scale 4: +0.8 px. Style 12, scale 2: +4.7 px; scale 4: +6.7 px. These match the base Mii's trend.
- Style 2, scale 2 read -22.8 px, but the frame shows the eyes inside glasses at about the model row. Tracker error; not used.

Still unmeasured: scales 3 and 5 for the second Mii, and any other Mii with glasses or a different eye shape.

## Eye scale, second and third Miis

Same tracker and setup as above (yPosition 12, yScale 3). Residual is measured minus the model row, no style argument.

Second Mii (picked entry 4):
- Style 2: scale 3 +0.7 px, scale 5 +1.2 px. Matches the base Mii's about-1 px result.
- Style 12: scale 3 +5.9 px, scale 5 +7.2 px. Matches the base Mii's style-12 trend.

Third Mii (picked entry 9):
- Style 2: scale 0 +3.1, scale 2 +5.9, scale 4 +8.8 px. The residual grows with scale. The frames agree by eye (pupils about 272 at scale 0, about 280 at scale 4).
- Style 12: scale 0 +5.3, scale 2 +9.9, scale 4 +14.2 px.

So the scale dependence is not just a function of style: the same style 2 is flat on the base and second Miis and grows with scale on the third. Some other field of the Mii, which this sweep did not vary, changes how the eye's drawn pupil moves with scale. No model is established yet. Next step: vary the face and body fields on the third Mii to find which one drives it.

## Driver of the eye scale drift: eye rotation

Third Mii (picked entry 9), style 2 with yScale 3 and xSpacing 2, colour 0, yPosition 12. Residual is measured minus the model row.

- Swapping any face, hair, eyebrow, nose, mouth, body, facial-hair, glasses, mole, colour or birthday group from the base Mii changes the drift by less than 0.1 px. Swapping the eye's yScale, xSpacing or colour changes nothing.
- Eye rotation is the driver. Rotation 4 gives drift of about 0.9 px (the base Mii's rotation). Other rotations give drift of up to 14 px per scale step.

Grid of residuals (rotation : residual px):
- scale 0: 1:8.9  2:6.1  3:3.1  4:0.2  5:-2.7  6:-5.5  7:-7.9 (rotation 0 fails the tracker)
- scale 2: 0:20.0  1:16.0  2:11.3  3:5.9  4:0.3  5:-3.9  6:-7.8  7:-10.4
- scale 4: 0:28.6  1:22.8  2:16.1  3:8.8  4:1.1  5:-4.5  6:-9.2  7:-12.7
- scale 6: 0:37.2  1:29.5  2:20.8  3:11.1  4:1.2  5:-5.6  6:-11.8  7:-16.2

At rotation 4 the residual is within about 1 px at every scale. The calibrated eye row was therefore fitted on rotation-4 eyes, and it is only correct for them. The per-style offsets seen earlier were the same effect: style fixes the eye art and its default rotation. Next step: a model with rotation and scale together, fitted to this grid and checked on other Miis.

## Eye rotation and scale model (fitted, then validated)

Residual (px, measured minus the model row) for style 2 eyes, as a function of rotation and scale. With d = rotation - 4:

residual = 0.2067 + 0.4161·s - 2.8184·d - 0.7948·s·d + 0.0312·d² + 0.0519·s·d²

Fitted on the third Mii's 31-point grid (rotations 0-7, scales 0-6): RMS 0.81 px, max 1.59 px.

Validation on two other Miis (base, picked entry 0; second, picked entry 4), rotations 2 and 6, scales 1, 3 and 5, not in the fit: 10 of 12 readings usable, RMS error 1.5 px, errors from -2.9 to +1.4 px. Two readings failed the tracker (base, rotation 6, scales 3 and 5).

Limits: one style (style 2), one yScale (3), xSpacing 2 and colour 0 throughout. The model covers the eye's vertical offset only, not the horizontal position or the brows and mouth. The model is not yet wired into `featureOriginY`.

## Wired into featureOriginY

`src/render/eye-rotation.ts` holds the fitted term. `featureOriginY(part, yPosition, eye?)` adds it to the eye row when `eye = { scale, rotation }` is passed. Brows and mouths are unaffected, and the style is not part of the term. Tests pin the zero at rotation 4, the two measured grid points at scale 4, and the mouth staying put. `pnpm test` in packages/mii passes 77/77.

No production code calls `featureOriginY` yet, so this changes no rendered output so far. Limits as above: one style, one yScale, one fit Mii, and style effects still unmodelled.

## Eyebrows and mouth: provisional (not fitted, not wired in)

Third Mii (picked entry 9). Residual is measured minus the calibrated model row. Trackers: brows are brown bars inside a face box x 215-300, y 205-275, with a pair matched within 30 px of the model; mouth is the dark or red pixels in a band from the model row minus 12 to plus 40.

- Mouth: residual +1.7 to +3.1 px across scales 0-6 and yScale 0-6. It rises about 0.3 px per yScale step and is roughly flat in scale. The mouth model is probably about 2 px low, not 15 px. An earlier visual reading of about +11 px was too high.
- Eyebrows: only some rotation and scale points give a reading. Between rotations 2 and 7 the residual falls about 2.7 px per rotation step, and it depends on scale at the lower rotations (for example, +9.1 px at scale 0 and rotation 2, +10.5 at scale 2 and rotation 3). The current brow model is only roughly right near rotation 5. Rotations 0, 1 and 8-11 have no reading, so there is no fit yet.

Not validated visually beyond the mouth sheet, and no model is wired in for either part.

## Coverage set: eye placement across the valid field space

Not all valid combinations (about 10^51 from the field ranges, so not feasible). Instead: 1004 cases, all strictly valid, made of one-at-a-time sweeps of every field (every valid value, others at the base Mii) plus 300 random valid Miis. Birthday month and day are kept non-zero together, since the renderer rejects zero. 1003 cases rendered; one random case (rand_29) failed to render. Renders stay local, not committed.

Eye residual (measured minus `featureOriginY('eyes', yPos, { scale, rotation })`), across the 1003 renders:
- 804 tracked (199 tracker failures, not counted).
- Median absolute error 0.9 px; 90th percentile 8.0 px; maximum 53.6 px.
- 110 cases over 6 px. Those cluster in eye styles 2, 8, 16, 24, 28, 48 and 52, so style is the main missing factor, as the earlier per-style results suggested.

The model holds for most of the field space but not for a set of eye styles, and the tracker misses about one case in five. Next: a per-style correction measured at a reference rotation, or a larger style sample.

## Per-style eye correction, wired in

`src/data/eye-style-correction.ts` holds a median correction per eye style, from the coverage set, for the 15 styles with at least five tracked cases. `featureOriginY(part, yPos, { scale, rotation, style })` adds it to eyes; unlisted styles get 0.

- Held-out check (fit on half the cases, tested on the other half): median error 0.9 px -> 0.0 px, p90 8.1 px -> 6.7 px. The halves share one base Mii in their sweeps, so this is optimistic.
- In-sample on all 804 tracked cases: median 0.0 px, p90 6.0 px, max 57 px.
- The remaining error is in the tail: styles 8, 4, 40, 44 and 24 have large per-style medians, and tracker failures leave about one case in five unmeasured.

Tests: `pnpm test` in packages/mii passes 78/78.

## The tail is mostly tracker error

The worst styles (8, 4, 40, 44, 24) have their largest residuals at rotation 0, scale 0 (for example 45 px, 46 px and 22 px). Two of those frames, checked by eye, show the eyes pushed out to the sides of the face, while the tracker matched the beard, glasses or nose instead. So the tail is mostly a tracker error at the extreme rotation, not a model error. The per-style medians are still in the -4 to -9 px range for these styles, so those corrections stand; the spread is inflated by the bad readings.

Next: fix the tracker's horizontal window so it reaches the side eyes at rotation 0, then re-measure these styles.

## Eye error with rotation 0 excluded

The rotation-0 readings are not trusted: the tracker fails there, and the eyes sit at the sides of the face. Rotation 0 is therefore left out of the figures below.

Rotations 1-7, coverage set, 659 of 703 cases tracked:
- Before the per-style correction: median 0.9 px, p90 1.4 px, max 42.9 px, 31 cases over 6 px.
- After the per-style correction (in-sample): median 0.0 px, p90 1.2 px, max 43.8 px, 29 cases over 6 px.

The remaining 31 cases over 6 px are tracker failures or outlier styles, not confirmed model errors. The luminance-threshold attempt to read rotation 0 was worse (median 13.5 px, 37 of 107 read) and is not used.

## Eyebrows and mouth across the coverage set

Residuals are measured minus the current model (eyebrows: `featureOriginY('eyebrows', yPos)`, no rotation term; mouth: `featureOriginY('mouth', yPos)`).

- Eyebrows: only 9 of 1003 cases read, so there are no usable brow statistics. The brow tracker needs a better locator before any brow claim.
- Mouth: all 1003 read, median 0.9 px, 90th percentile 14.9 px, 280 cases over 6 px. The tail is not trusted: the tracker can match the nose or moustache when the mouth is dark or sits low. The median is consistent with the calibrated mouth row, but the tail is unvalidated.

Rotation 0 (eyes): still unmeasured. Visual reads are too coarse for a per-case correction (earlier reads disagreed by 10 px or more), so rotation 0 stays excluded.

## Correction: the eye figures above do not hold

The figures in the sections above (median 0.0 px, the rotation and scale term validated to 1.5 px, the per-style correction) are withdrawn. They came from a coverage set that was almost entirely one base Mii at rotation 4 and scale 4 (655 of 659 rotation 1-7 cases), so they cannot show the model generalises. The per-style correction was fitted to that set and is unvalidated.

A stratified set (480 cases: every eye style 0-59, rotations 0-7, scales 0-7, yPosition spread, eight base Miis from the corpus) gives a different picture.

Measured with an eye-colour twin, not the pupil tracker. Each case is rendered twice, once as-is and once with only `eyes.colour` changed. The eyes are the pixels that differ, and each eye's centroid is compared with the model. 387 of 480 cases measure (the rest are listed below):
- Left and right eyes agree: median gap 0.2 px.
- Residual (measured minus model): median absolute 8.9 px, p90 20.6 px, signed median -7.2 px. The model sits about 7 px low.
- 249 of 387 over 6 px.
- The signed bias is negative across rotations (-3 to -12 px) and scales (-4.5 to -12.3 px). The spread is wider than a single offset explains.

The pupil tracker is not used for these figures. A window centred on the model rejects the cases the model gets wrong, and an unconstrained search picks up brows, hair and mouth (median 13.4 px, p90 54 px). The earlier tracker results are withdrawn for the same reason.

Unmeasured: 93 of 480 cases. 56 of these are styles 13, 14, 21, 23, 26, 34 and 47 (eight cases each), which show no change under an eye-colour twin, so the method cannot see them. The other 37 have too few eye pixels in the difference mask. The method is therefore blind to these styles, not wrong about them.

Open: the model is about 7 px low on average, and the spread (p90 about 21 px) is not explained by a constant.

Factors (share of residual variance explained, eta squared, 387 measured cases): eye style 0.38, yPosition 0.07, rotation 0.05, scale 0.02. Eye style is the main factor. Per-style mean residuals run from about -20 px (style 50) to +3 px (style 41), with 6-8 cases per style, so each mean is noisy (standard error about 3 px).

Split-half check of a per-style offset (fit on one half, test on the other):
- Fit A, test B: median 6.7 px raw, 6.5 px with the offset; p90 15.7 px raw, 13.3 px with it.
- Fit B, test A: median 8.1 px raw, 7.2 px with it; p90 17.7 px raw, 14.9 px with it.

Faceline (`face.shape`) is a candidate term the model does not use. Grouping by faceline cuts the within-group spread from 10.1 px to 6.8 px, and the group means run from about -20 px to +9 px. Split-half (random case split, not split by base Mii):
- Faceline offset alone: median 4.3-4.5 px, p90 11.9-12.3 px (raw constant: median 7.1-8.1 px, p90 15.9-17.9 px).
- Faceline and eye-style offsets together: median 3.5-3.9 px, p90 9.6-10.8 px.

This is the largest effect found so far, but the split shares base Miis across halves, so it is not yet a clean test. It needs a split by base Mii before any term is wired into `featureOriginY`.

Reference: a per-style eye rotation group in the public Mii Creator app. Its UI adds the change in a per-eye-style group value to the eye rotation when the style changes, so the apparent eye angle stays the same across styles. The app is unlicensed, so only the numeric table was read and nothing was copied. Across 53 styles, that group correlates with our per-style residual means at 0.70: group -1 styles average -12.9 px, group 0 styles average -4.1 px.

Test: shift each case's rotation by the group value (sign -1, one sign tested) before the rotation term. Median absolute residual 8.9 to 7.2 px, p90 20.6 to 17.7 px, signed median -7.2 to -4.4 px. A partial improvement only, not wired into `featureOriginY`. The group table is external and was not fitted to our data, but only one sign was tried, so this needs a held-out check.

Held-out check, split by base Mii (13 bases per half, 96 and 291 cases, unbalanced):
- Constant, no shift: median 7.7 / 7.1 px, p90 17.9 / 14.9 px (test on each half).
- Constant with the group shift: median 6.7 / 6.8 px, p90 15.9 / 13.1 px.
- Per-style offset, with or without the shift: no gain beyond the constant.

The group shift is the only per-style term that survives a split by base, and it is worth about 1 px on the median and 1-2 px on the p90. The eye model is still not adequate, with a median near 7 px and a p90 of 13-16 px. The group shift is a candidate for the rotation model, not a fix, and is not wired into `featureOriginY`.

Rebuilt with a valid design key (all non-eye fields, 50 designs, matching the 50 corpus bases). Eye residual, 387 measured cases: within a design and eye style the SD is 3.2 px (repeatability 0.3 px); design explains 59% of the residual variance. Held out by design (two halves), the rotation-group shift gives median 6.2 / 7.2 px against 7.3 / 7.8 px without it, and per-style offsets add nothing. Single non-eye fields predict the design offset only weakly (facial hair yPosition r 0.51, nose yPosition 0.48, wrinkles -0.44 across 46 designs). Five-fold CV over designs: the best (wrinkles) gives median 4.2 px but p90 12.2 px, against 6.5 / 11.9 px for a constant, and nothing is robust enough to wire in. Eyebrows, held out by design (38 designs, 194 cases): linear brow rotation gives median 9.4 px and p90 24.7 px against 11.9 / 36.0 px for a constant.

Larger design set (166 corpus designs, 664 eye cases, 537 measured across 165 designs): the design explains 69% of the eye residual variance. The median absolute residual is 7.8 px, p90 22.4 px, signed median -5.5 px. Correlations of design mean residual with non-eye scalar fields are weaker than in the 50-design set: facial hair mustache -0.38, nose scale -0.31, wrinkles -0.27. Five-fold CV over designs: mustache lowers the median (6.6 to 5.5 px) but its p90 rises (14.2 to 14.5 px); nose scale and wrinkles change nothing. The earlier facial-hair yPosition correlation (0.51, 46 designs) did not survive, so it was chance. Conclusion: the design effect is real, but no single non-eye scalar field explains it. It may be a joint or mesh-level property of the design, not a scalar field.

Faceline is the term that holds. Across 158 designs, faceline (`face.shape`, 12 values) explains 77% of the between-design variance of the eye residual. Group means run from about -19 px (shapes 2, 6, 7) to +7.5 px (shape 9). Held out by design, a faceline lookup takes the case median from 7.9 to 5.2 px and the p90 from 18.1 to 12.3 px. Fitted on the large set alone and tested on the stratified cover2 set (387 cases, a separate measurement): median 7.5 to 4.6 px, p90 16.9 to 11.7 px.

This is the strongest result so far, and it still leaves a p90 of about 12 px, so the eye model is not yet adequate. The shape offsets absorb part of the overall model bias, so the lookup is best read as a faceline correction, not an independent offset.

Brow rotation 0-2, larger set: 166 designs at each of rotations 0, 1 and 2 (397 of 498 measured). Median residuals +19, +18.5 and +16 px, against +22, +17 and +12 px from the linear term. The earlier +26 px at rotation 1 was a small-sample artefact. On all 591 brow cases from 203 designs, a linear term (offset = 22.10 - 5.15 x rotation) held out by design takes the median from 13.0 to 10.1 px and the p90 from 35.2 to 24.8 px. After the term the residual medians by rotation are within -4 to +5 px. Wired into `featureOriginY` as an optional eyebrow argument, with tests. The remaining brow spread is design, style and scale, not rotation.

Faceline does not explain the brows. Across the brow set (194 cases), faceline accounts for 15% of the brow residual variance, and a faceline lookup, cross-validated, is no better than a constant (median 13.3 vs 11.8 px). Brow rotation remains the only brow term with support. It is not wired in: rotations 0 and 1 measure about +12 and +26 px, where a linear term predicts about -5 to -7 px, so it would make those cases worse.

Earlier, withdrawn: the "within-base" eye analysis below was invalid. It grouped cases by name and creator only, and those fields do not identify one Mii design. A subagent check found that sex, height, weight, face, hair, eyebrows, nose and mouth all vary within these groups, so the groups are not bases. The 7 px within-group SD, the 30% between-base share and the claim that the spread depends on the base Mii are therefore unsupported. What still holds: two colour twins of the same case agree to 0.3 px SD, so the measurement is repeatable. The source of the eye spread is unknown. A valid analysis needs a base key built from the full non-eye parameters.

Eyebrows (stratified set, brow-colour twin, 451 of 480 measured, left and right agree to 0.2 px): the model row is about 11 px low (median absolute 10.9 px, p90 23.9 px, signed median -10.9 px). Brow rotation is the main factor: the residual median runs from +0.5 px at rotation 3 to -28.7 px at rotation 8. A linear brow-rotation term, held out by base, takes the median from 7.4 to 6.6 px and 8.2 to 6.9 px, and the p90 from 16.3 to 12.6 px and 16.3 to 15.1 px. The slope differs between halves (-4.9 and -7.4 px per step). The set only covers brow rotations 3 to 8, so this cannot be extrapolated to 0-2 or 9-11. Not wired into `featureOriginY`.

Caveat on every "split by base" result in this section: the groups came from the name-based key, so held-out results are only as good as that split and may leak between related Miis. The brow CV used the source base hex prefix as its key, which is a different, unvalidated grouping.

Face parameters and the eye spread: RETRACTED. This correlation (makeup at 0.51, faceline and others weak) used the same invalid name-based grouping, so it is not evidence. A preliminary faceline correlation of -0.63 with n=26 from the same subagent check uses that grouping too and is not trusted. Faceline as a term is not established.

Eyebrows, extended set (240 cases, brow rotation spread across 0-11, 194 measured, left and right agree to 0.2 px): the median residual by brow rotation is +12 (rotation 0, n 11), +26 (1, n 17), +9 (2), +7 (3), 0 (4), -2 (5), -10 (6), -11 (7), -18 (8), -25 (9), -21 (10), -31 (11). A linear brow-rotation term fits better than a wrapped one (slope -5.2 px per step, median abs 9.3 px, p90 24 px; wrapped rmse 21 px against 15 px linear). Rotations 0 and 1 do not follow the line and are not explained. They have few cases, so they are unresolved, not modelled. Not wired into `featureOriginY`.

Held-out check of the wired eyebrow intercept (194 cases, 38 designs, leave-one-design-out): the current term gives median 9.3 px and p90 24.1 px. A linear refit on this set gives 9.5 and 23.8 px, and per-rotation medians give 10.7 and 24.4 px. Refitting the intercept does not generalise, so the wired term is kept. The remaining error is design-to-design spread, not the rotation 0 and 1 offset.

Reference-renderer lead (behaviour only): the eyebrow rotation the renderer uses is the Mii rotation field minus a per-style offset, taken mod 32 steps. Tested on the same 194 cases (38 designs, leave-one-design-out): using the raw rotation gives median 9.5 px and p90 23.8 px; using rotation minus the style offset gives 9.5 and 25.1 px; the wrapped version gives 12.7 and 26.1 px. No gain, so the style offset is not the source of the brow spread on this set. A sine/cosine model of the rotation (raw or style-corrected angle), which is the geometric form, also gives no gain: median 10.2 to 10.3 px, p90 24.3 to 24.8 px, against 9.5 and 23.8 px for the linear term. The rotation form is not the limit; the brow spread is not explained by rotation or style on this set.

Brow scale (reference source: the brow is scaled and rotated about its origin, so scale should modify the rotation effect). Held out by design, 194 cases: linear term 9.5 / 23.8 px; adding brow scale and its interaction with rotation gives 8.2 / 22.5 px (median / p90). The gain is small and rests on 38 designs. Brow yScale is 3 in 182 of 194 cases, so its effect cannot be tested on this set. Not wired into featureOriginY; needs a larger set with yScale variation before it is adopted.

Larger brow batch (29 designs, rotations 0-11, yScale 0/3/6; 956 measured cases after dropping 124 with too few brow pixels in the window; left and right averaged). yScale does move the brow: about 3 px per 3 steps at rotation 4. Held out by design: the wired term gives median 7.8 px and p90 18.4 px; a linear refit on rotation gives 6.8 and 15.8 px; adding yScale and scale gives 6.6 and 15.2 px. So the gain from yScale and scale is small. After rotation, yScale and scale, about 79% of the residual variance lies between designs. Faceline lookup of the adjusted residual, held out by design, gives median 5.1 and p90 12.4 px (constant 6.3 and 15.0 px). The per-faceline group means range from about +4.5 px (shape 0) to -10.8 px (shape 7), but most groups hold 1 to 3 designs. This conflicts with the earlier 591-case brow result, where faceline did not beat a constant. Not wired. Needs the 591-case set rechecked with the same lookup before any decision.

## Full brow position grid (fixed base Mii)

Grid: eyebrow style 0-23 x rotation 0-11 x scale 0-8 x yScale 0-6 x yPosition 3-18, 290,304 cases, each with a colour twin, measured with a window centred on the wired prediction (plus or minus 60 px). 265,434 cases have both sides measured; 24,870 were excluded (too few brow pixels). Left and right agree to a median of about 0.2 px. All cases share one base Mii, so the grid cannot test design-level effects.

Results (residual = measured minus wired model; held out by eyebrow style):
- Wired term: median 8.8 px, p90 21.9 px.
- Rotation only (linear refit): median 7.1, p90 17.5.
- Rotation, yPosition, scale and yScale (linear): median 6.5, p90 16.3.
- Full linear with rotation, scale and yScale interactions: median 4.3, p90 13.5.
- Constant residual: median 15.9, p90 38.4.

Position bias: the signed median residual falls with yPosition, from +13.8 px at 3 to +2.3 px at 18 (about +11 px at 7-9, +3 px at 15-18). Fitted per-yPosition shifts are +19.9 (3), +9.5 (4), +3.7 (5), +2.2 (6), +1.2 (7), 0 (8), then -1 to -5 (9-18). The wired model is fitted on yPosition 7-15, so the low end is an extrapolation and is wrong. With the per-yPosition shift and a linear rotation term, held out by style: median 6.9, p90 17.4.

Visual check (style 5, scale 4, yScale 3, sampled over yPosition 3/10/18 and rotation 0/6/11, sheet in yb/sheets/yp_rot_sheet.png): at yPosition 10 and 18 the predicted and measured lines sit within a few pixels of the brow. At yPosition 3 the brows sit on the hairline, and at rotation 6 no brow appears in the measurement window, so those measurements are not reliable.

Conclusion: the wired position model is biased at low yPosition and misses rotation, scale and yScale interactions. Even the best held-out fit is about 4 px median and 13 px p90 on one base design, so the design-level spread found earlier still dominates. Nothing is wired in; the next step is a larger set across designs, with the low yPosition range treated separately.

A per-style offset alone helps the tail a little and the median very little. Even with it, the held-out p90 is about 14 px, so the eye model is not adequate. The within-style spread (sd about 8 px) is the larger part of the error, and its cause is not identified. A per-style table should not be wired into `featureOriginY` on this evidence.

## Mouth: colour twin does not isolate most styles

A mouth-colour twin was tried on 30 random mouth styles from the corpus designs. Only 10 of 30 produced a difference mask of 50 px or more, and the median was 0 px. The colour setting does not change the render for most mouth styles, so this method cannot measure the mouth across styles. The mouth is therefore still unmeasured apart from the earlier tracker results, which are not trusted. A different isolation method is needed before the mouth can be modelled.

## Brow faceline recheck on a design set (165 designs)

Rebuilt because the 591-case set and the 29-design batch are no longer on disk. Every corpus design (166 `.ffsd` files, leak folders excluded; 165 usable after the measurement dropped one) was rendered at brow rotations 0, 1 and 2 with its own other fields. Brow centre from colour-twin differencing, left and right averaged (L-R disagreement median 0.2 px, p90 0.6 px). 495 measured cases.

Held out by design (5 folds, split by design):
- Wired term: median 8.75 px, p90 16.62 px.
- Constant offset on the wired residual: median 7.10 px, p90 15.59 px.
- Faceline lookup on the wired residual (mean residual per `face.shape`): median 4.18 px, p90 9.38 px.

This reverses the 194-case result (line 304), which was on one base Mii and was not design-held-out. It also agrees with the 29-design batch (line 322). The faceline lookup is the first brow term that beats a constant on held-out designs.

Caveats: shapes 8, 10 and 11 cover only 3, 4 and 2 designs, so their means are noisy. The lookup is not wired into `featureOriginY`. Before wiring, check it on a fresh design set and decide how to handle the thin shapes (pooling or shrinkage).

### Wired: eyebrow faceline correction

Shipped as `EYEBROW_FACELINE_CORRECTION` (`src/data/eyebrow-faceline-correction.ts`), applied on top of the rotation term when `featureOriginY('eyebrows', ...)` is given `faceShape`. Shrunk means (5 pseudo-designs toward the overall mean), chosen by 5-fold design-held-out CV: k=5 gave the lowest median (4.04 px), with k from 0 to 8 all between 4.04 and 4.20 px. Fitted on rotations 0-2 only.

Fresh check, same 165 designs at rotations 3-5, which were not used for the fit:
- Wired term: median 6.47 px, p90 14.34 px.
- Constant: median 6.25 px, p90 18.33 px.
- Faceline lookup, unshrunk: median 5.70 px, p90 10.93 px.
- Faceline lookup, shrunk k=5 (shipped): median 5.87 px, p90 11.17 px.

The gain against the wired term holds on fresh rotations, but it is modest. p90 is still about 11 px against the 3 px target. Shape 9 (+16.9 px) and shape 2 (-5.5 px) carry the largest shifts. Shape 8, 10 and 11 remain thin (3, 4, 2 designs).

## Editor layout (Wii U Mii Maker, observed)

These are observations of the Wii U Mii Maker application's data and control flow, not code. They
were read from a user-owned console dump, and no machine code is reproduced here.

- **Grid order:** the editor's style-order tables are present in the app's data and match
  `EDITOR_ORDER_WIIU` exactly for face (12), hair (132), eyebrows (24), eyes (60), nose (18) and
  mouth (36). Hair starts at cell 36 of the face block (address `0x10950`, not `0x10940`).
- **Glasses, beard, moustache:** glasses have 9 entries, beard and moustache 6 each, all identity
  permutations. Which 6-entry table is beard and which is moustache is known only from position.
- **Part IDs and page sizes** (medium or low confidence where marked):

| Part ID | Part | Confidence | Cells | Pages |
|---|---|---|---|---|
| 0 | Face | medium | 36 (12 distinct) | 1 |
| 1 | Hair | high | 132 | 11 |
| 2 | Eyebrows | high | 24 | 2 |
| 3 | Eyes | high | 60 | 5 |
| 4 | Nose | high | 18 | 2 |
| 5 | Mouth | high | 36 | 3 |
| 6 | Unknown (facial hair, glasses or mole) | low | 9 | 1 |
| 7 | Unknown | low | none | 1 |

  The face count does not match its page count, and the source of the part ID at runtime is not
  established.

## Not established

- **Mesh mapping:** no table or code path mapping a style to an archive shape was found. Searches
  covered 132-entry windows in every decompressed section (against the hair widths), the FFL
  character-model code in `WAGONU.rpx` and `surf.rpx`, and the app's own code. The FFL internals
  are stripped, so the shape lookup remains unresolved.
- **Mole:** no separate table was found.

## Vertical check against the reference renderer (visual)

Four corpus Miis were rendered by the local FFL-Testing renderer (user-allowed, local only) and
the vertical rows from `featureOriginY` were drawn over each render. The check is visual, not a
pixel measurement.

- c04 (eyes Y 11, brows Y 10, mouth Y 14): the brow and mouth rows sit on their features; the eye row is a few px high.
- c03 (eyes Y 12, brows Y 10, mouth Y 11): the eye row is about 15-20 px above the eyes, and the mouth row about 15-20 px above the mouth.

Conclusion: the vertical model is not yet reliable. It ignores `yScale` and the face's own vertical
placement, which matches the residuals recorded above. The reference renders contain Nintendo
textures and are not committed.

## Correction: template-matched residuals (supersedes the visual check above)

Re-fitting against the mask renders with the current placement code gives:

- Horizontal (`dfit`, 67 matched rows with precision >= 0.8): eyes mean offset 0.3 px, sd 1.1 px; eyebrows mean 0.3 px, sd 0.9 px; slope on `xSpacing` about -0.3 px per step (flat).
- Vertical (`vfit`, same rows): eyes mean -0.2 px, sd 3.0 px; eyebrows mean 0.6 px, sd 1.9 px.
- `yScale` and rotation do not explain the vertical scatter. The eyebrow `yScale` term fails leave-one-out (2.47 px against 1.91 px for a constant), and the corpus has only two `yScale` values (3 and 4).

Two errors were found and fixed along the way. `dfit.mjs` called `featureOriginSpacing` with the old
argument list, so its earlier output (sd 8 px) was stale and is not used here. The regression's large
constant for eyes was a rotation/scale artefact, not a real offset.

The visual vertical check above (eye rows about 15-20 px high on c03) is not reproduced by template
matching. The overlay used Miis outside the matched set and the normal-mode frame, so it is not evidence
of a model error. The model needs no change on these numbers.
