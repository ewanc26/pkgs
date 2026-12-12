/**
 * Turning image files into emoji: names, image types and blob CIDs.
 *
 * Nothing here needs Node, so a web frontend can share it.
 */

import { MAX_EMOJI_BYTES, type EmojiMimeType } from './bluemoji.js'

/** What Colibri accepts as an emoji name: lowercase letters, digits and underscores. */
export const EMOJI_NAME = /^[a-z0-9_]{2,32}$/
export const MAX_NAME_LENGTH = 32
export const MAX_PACK_NAME_LENGTH = 64

/**
 * The emoji name for a file: its base name without the extension, lowercased,
 * with every run of other characters turned into one underscore. Returns
 * undefined when nothing usable is left.
 */
export function emojiNameFor(path: string, prefix = ''): string | undefined {
  const base = path.split('/').pop() ?? ''
  const stem = base.includes('.') ? base.slice(0, base.lastIndexOf('.')) : base
  const name = (prefix + stem)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, MAX_NAME_LENGTH)
    .replace(/_+$/, '')
  return EMOJI_NAME.test(name) ? name : undefined
}

/** `name`, or `name_2`, `name_3`… — the first not in `taken`, kept within 32 characters. */
export function uniqueName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name
  for (let n = 2; ; n++) {
    const suffix = `_${n}`
    const candidate = name.slice(0, MAX_NAME_LENGTH - suffix.length) + suffix
    if (!taken.has(candidate)) return candidate
  }
}

/** A pack name from the ZIP's file name. */
export function packNameFor(path: string): string {
  const base = path.replace(/\\/g, '/').split('/').pop() ?? ''
  const name = base.replace(/\.(zip|png|apng|gif|webp)$/i, '').replace(/^\.+/, '').replace(/[_-]+/g, ' ').trim()
  return (name || 'Emoji').slice(0, MAX_PACK_NAME_LENGTH).trim()
}

/** Check a pack name as Colibri does, returning it trimmed. */
export function checkPackName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('The pack name is empty.')
  if (trimmed.length > MAX_PACK_NAME_LENGTH) {
    throw new Error(`The pack name is longer than ${MAX_PACK_NAME_LENGTH} characters.`)
  }
  return trimmed
}

/**
 * The image type from a file's first bytes; the extension is not trusted.
 * Returns undefined for anything Colibri does not accept.
 */
export function sniffImage(bytes: Uint8Array): EmojiMimeType | undefined {
  const at = (offset: number, ...values: number[]) => values.every((v, i) => bytes[offset + i] === v)
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif'
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'
  return undefined
}

export { MAX_EMOJI_BYTES }

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567'

/**
 * The CID a PDS gives these bytes as a blob (CIDv1, raw codec, sha-256,
 * base32). Knowing it before uploading lets geode tell an emoji it already
 * imported from a different one with the same name.
 */
export async function blobCid(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))
  // version 1, raw codec (0x55), sha2-256 (0x12) of 32 bytes (0x20)
  const cid = new Uint8Array([0x01, 0x55, 0x12, 0x20, ...digest])
  let out = 'b'
  let bits = 0
  let value = 0
  for (const byte of cid) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      bits -= 5
      out += BASE32[(value >>> bits) & 31]
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31]
  return out
}
