/**
 * AT Protocol base-32 codec.
 *
 * AT Protocol uses a custom base-32 alphabet, not standard RFC 4648.
 */
const S32 = '234567abcdefghijklmnopqrstuvwxyz';

// Reverse lookup built once at module load.
const S32_MAP: Record<string, number> = {};
for (let i = 0; i < S32.length; i++) S32_MAP[S32[i]] = i;

export function s32encode(n: number): string {
  if (n === 0) return '2';
  let s = '';
  let v = n;
  while (v > 0) {
    s = S32[v % 32] + s;
    v = Math.floor(v / 32);
  }
  return s;
}

export function s32decode(s: string): number {
  let n = 0;
  for (const ch of s) n = n * 32 + (S32_MAP[ch] ?? 0);
  return n;
}
