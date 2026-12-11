#!/usr/bin/env node
/**
 * Render each web app's og.svg to og.png, beside it: static/ for the SvelteKit
 * apps, public/ for croft-click.
 *
 * Link previews on Bluesky, X, Facebook, Discord and Slack need a raster
 * image, so the OG tags point at og.png and og.svg stays the source. Run this
 * after changing an og.svg:
 *
 *   node scripts/render-og.mjs
 *
 * Text uses the first font in each SVG's stack that is installed here (SF Pro
 * and Helvetica Neue on a Mac). Inter, bundled with @ewanc26/og, is always
 * loaded too, so a machine with none of the others still renders the same.
 */

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// resvg is a dependency of @ewanc26/og; borrow it rather than adding one here.
const { Resvg } = createRequire(join(root, 'packages/og/package.json'))('@resvg/resvg-js')

const WIDTH = 1200
const FONTS = ['Inter-Regular.ttf', 'Inter-Bold.ttf'].map((file) => join(root, 'packages/og/fonts', file))

for (const pkg of readdirSync(join(root, 'packages')).sort()) {
  const svgPath = ['static', 'public']
    .map((dir) => join(root, 'packages', pkg, dir, 'og.svg'))
    .find((path) => existsSync(path))
  if (!svgPath) continue
  const png = new Resvg(readFileSync(svgPath), {
    fitTo: { mode: 'width', value: WIDTH },
    font: { loadSystemFonts: true, fontFiles: FONTS, defaultFontFamily: 'Inter' },
  }).render()
  const out = join(dirname(svgPath), 'og.png')
  writeFileSync(out, png.asPng())
  console.log(`${pkg}/${basename(dirname(svgPath))}/og.png  ${png.width}x${png.height}`)
}
