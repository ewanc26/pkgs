/** What Jasper offers, declared once for its terminal menu, `--help` and jasper-web. */
import type { Target } from './types.js';

export interface TargetOffering {
  value: Target;
  label: string;
  hint: string;
}

export const TARGETS: readonly TargetOffering[] = [
  { value: 'grain', label: 'Grain', hint: 'social.grain.photo — single photos and galleries' },
  { value: 'spark', label: 'Spark', hint: 'so.sprk.feed.post — posts, stories and videos (up to 12 images)' },
  { value: 'bluesky', label: 'Bluesky', hint: 'app.bsky.feed.post — photo posts only (up to 4 images); supported, but Grain or Spark are recommended' },
];
