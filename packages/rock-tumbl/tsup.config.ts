import { defineConfig } from 'tsup'

export default defineConfig([
  // ── Library (index) ─────────────────────────────────────────────────────
  {
    entry: { index: 'src/index.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    clean: true,
    sourcemap: true,
    splitting: false,
  },
  // ── CLI binary ──────────────────────────────────────────────────────────
  {
    entry: { bin: 'src/bin.ts' },
    format: ['esm'],
    dts: false,
    sourcemap: true,
    banner: { js: '#!/usr/bin/env node' },
  },
  // ── Tests (built for node --test) ───────────────────────────────────────
  {
    entry: {
      'tests/rock-tumbl.test': 'src/tests/rock-tumbl.test.ts',
      'tests/cover-image.test': 'src/tests/cover-image.test.ts',
      'tests/media-refs.test': 'src/tests/media-refs.test.ts',
      'tests/restart.test': 'src/tests/restart.test.ts',
    },
    format: ['esm'],
    dts: false,
    sourcemap: true,
    platform: 'node',
    noBundle: true,
    removeNodeProtocol: false,
  },
  // The interface tests are bundled, as they import sources that are not built one by one.
  {
    entry: { 'tests/tui.test': 'src/tests/tui.test.ts' },
    format: ['esm'],
    dts: false,
    platform: 'node',
    removeNodeProtocol: false,
  },
])
