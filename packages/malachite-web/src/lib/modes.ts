import { Music2, Disc3, Layers2, RefreshCw, ListFilter, Apple, Youtube, Waves, Sparkles, Eraser } from '@lucide/svelte';
import { MALACHITE_MODES, malachiteModeNeeds } from '@ewanc26/croft-click-core';
import type { ToolOffering } from '@ewanc26/landing-ui';
import type { ImportMode } from '#lib/types.js';

const ICONS: Record<ImportMode, ToolOffering['icon']> = {
  lastfm: Music2,
  spotify: Disc3,
  apple: Apple,
  youtube: Youtube,
  listenbrainz: Waves,
  combined: Layers2,
  sync: RefreshCw,
  deduplicate: ListFilter,
  polish: Sparkles,
  cleanup: Eraser,
};

/** Malachite's modes, as its CLI lists them, with an icon each. */
export const MODES: ToolOffering<ImportMode>[] = MALACHITE_MODES.map((mode) => ({ ...mode, icon: ICONS[mode.value] }));

/** Which file sources does a given mode require? */
export const modeNeeds = malachiteModeNeeds;

/** Wizard step labels for a given mode. */
export function stepLabelsFor(mode: ImportMode | null): string[] {
  return mode === 'deduplicate' || mode === 'polish' || mode === 'cleanup'
    ? ['Mode', 'Sign in', 'Options', 'Run']
    : ['Mode', 'Sign in', 'Files',   'Options', 'Run'];
}
