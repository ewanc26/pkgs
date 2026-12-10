/**
 * Bluemoji records, as Colibri Social writes them for a user's own emoji.
 *
 * Colibri keeps a user's custom emoji and packs in their own repo using the
 * Bluemoji lexicons: one `blue.moji.collection.item` per emoji, keyed by its
 * name; one `blue.moji.packs.pack` per pack; and one `blue.moji.packs.packitem`
 * per emoji in a pack. The shapes here match Colibri's own writer
 * (`packages/sdk/src/emoji/providers/bluemoji.ts` in colibri-social/colibri.social),
 * so what geode writes reads back in Colibri exactly as an emoji uploaded there.
 */

export const BLUEMOJI = {
  item: 'blue.moji.collection.item',
  pack: 'blue.moji.packs.pack',
  packItem: 'blue.moji.packs.packitem',
  formatsV1: 'blue.moji.collection.item#formats_v1',
} as const

/** Colibri's limit for one emoji image, in bytes. */
export const MAX_EMOJI_BYTES = 128_000

/** The image types Colibri accepts for an emoji. */
export type EmojiMimeType = 'image/png' | 'image/webp' | 'image/gif'

export interface BlobRef {
  $type: 'blob'
  ref: { $link: string }
  mimeType: string
  size: number
}

export interface BluemojiItem {
  $type: typeof BLUEMOJI.item
  name: string
  createdAt: string
  formats: {
    $type: typeof BLUEMOJI.formatsV1
    original: BlobRef
    png_128?: BlobRef
    webp_128?: BlobRef
    gif_128?: BlobRef
  }
}

export interface BluemojiPack {
  $type: typeof BLUEMOJI.pack
  name: string
  description?: string
  createdAt: string
}

export interface BluemojiPackItem {
  $type: typeof BLUEMOJI.packItem
  subject: string
  pack: string
  createdAt: string
}

const FORMAT_KEY: Record<EmojiMimeType, 'png_128' | 'webp_128' | 'gif_128'> = {
  'image/png': 'png_128',
  'image/webp': 'webp_128',
  'image/gif': 'gif_128',
}

/** The `blue.moji.collection.item` record for an emoji. Its record key is `name`. */
export function itemRecord(name: string, blob: BlobRef, createdAt: string): BluemojiItem {
  const key = FORMAT_KEY[blob.mimeType as EmojiMimeType] ?? 'png_128'
  return {
    $type: BLUEMOJI.item,
    name: `:${name}:`,
    createdAt,
    formats: { $type: BLUEMOJI.formatsV1, original: blob, [key]: blob },
  }
}

export function packRecord(name: string, createdAt: string, description?: string): BluemojiPack {
  const value: BluemojiPack = { $type: BLUEMOJI.pack, name, createdAt }
  if (description) value.description = description
  return value
}

export function packItemRecord(subject: string, pack: string, createdAt: string): BluemojiPackItem {
  return { $type: BLUEMOJI.packItem, subject, pack, createdAt }
}

export function recordUri(did: string, collection: string, rkey: string): string {
  return `at://${did}/${collection}/${rkey}`
}
