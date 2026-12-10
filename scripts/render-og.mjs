#!/usr/bin/env node
/**
 * Render each web app's static/og.svg to static/og.png.
 *
 * Link previews on Bluesky, X, Facebook, Discord and Slack need a raster
 * image, so the OG tags point at og.png and og.svg stays the source. Run this
 * after changing an og.svg:
 *
 *   node scripts/render-og.mjs
 *
 * Text is drawn with the fonts installed on this machine, so render on a Mac
 * to match the SF Pro / Helvetica Neue the SVGs ask for.
 */

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// resvg is a dependency of @ewanc26/og; borrow it rather than adding one here.
const { Resvg } = createRequire(join(root, 'packages/og/package.json'))('@resvg/resvg-js')

const WIDTH = 1200

for (const pkg of readdirSync(join(root, 'packages')).sort()) {
  const svgPath = join(root, 'packages', pkg, 'static', 'og.svg')
  if (!existsSync(svgPath)) continue
  const png = new Resvg(readFileSync(svgPath), {
    fitTo: { mode: 'width', value: WIDTH },
    font: { loadSystemFonts: true, defaultFontFamily: 'Helvetica Neue' },
  }).render()
  const out = join(dirname(svgPath), 'og.png')
  writeFileSync(out, png.asPng())
  console.log(`${pkg}/static/og.png  ${png.width}x${png.height}`)
}
