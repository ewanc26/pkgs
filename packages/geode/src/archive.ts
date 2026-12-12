/**
 * Reading emoji out of a ZIP.
 *
 * Every PNG, WebP or GIF in the archive, at any depth, becomes one emoji
 * named after its file. Takes a Blob, so it works in a browser too.
 */

import { BlobReader, Uint8ArrayWriter, ZipReader, type FileEntry } from '@zip.js/zip.js'
import { MAX_EMOJI_BYTES, type EmojiMimeType } from './bluemoji.js'
import { blobCid, emojiNameFor, sniffImage, uniqueName } from './emoji.js'

export interface EmojiFile {
  /** Path inside the ZIP. */
  path: string
  /** The emoji name, without colons. */
  name: string
  mimeType: EmojiMimeType
  bytes: Uint8Array
  /** The CID the PDS will give these bytes. */
  cid: string
}

export interface SkippedFile {
  path: string
  reason: string
}

export interface EmojiArchive {
  emojis: EmojiFile[]
  skipped: SkippedFile[]
  /** Files whose name was taken by an earlier file, so got a suffix. */
  renamed: Array<{ path: string; from: string; to: string }>
}

export interface ReadOptions {
  /** Put in front of every emoji name, e.g. `blob_`. */
  prefix?: string
  maxBytes?: number
}

const IMAGE_EXTENSION = /\.(png|apng|gif|webp)$/i

/** Whether a path names an image file rather than a ZIP. */
export function isImagePath(path: string): boolean {
  return IMAGE_EXTENSION.test(path)
}

/** Paths that are archive clutter rather than content: macOS resource forks and folder files. */
export function isClutter(path: string): boolean {
  const parts = path.split('/')
  const base = parts[parts.length - 1] ?? ''
  return parts.includes('__MACOSX') || base.startsWith('._') || base === '.DS_Store' || base === 'Thumbs.db'
}

function entryPath(name: string): string {
  return name.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^\.\//, '')
}

export async function readEmojiArchive(zipFile: Blob, options: ReadOptions = {}): Promise<EmojiArchive> {
  const maxBytes = options.maxBytes ?? MAX_EMOJI_BYTES
  const zip = new ZipReader(new BlobReader(zipFile))
  const result: EmojiArchive = { emojis: [], skipped: [], renamed: [] }
  try {
    const entries = (await zip.getEntries())
      .filter((entry) => !entry.directory && entry.filename)
      .map((entry) => ({ entry: entry as FileEntry, path: entryPath(entry.filename) }))
      .filter(({ path }) => !isClutter(path))
      // Sorted, so the pack's order and any name suffixes are the same every run.
      .sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true }))

    const taken = new Set<string>()
    for (const { entry, path } of entries) {
      const skip = (reason: string) => result.skipped.push({ path, reason })
      if (path.split('/').includes('..')) {
        skip('unsafe path')
        continue
      }
      if (!IMAGE_EXTENSION.test(path)) {
        skip('not a PNG, WebP or GIF')
        continue
      }
      // Checked before unpacking, so an oversized (or hostile) entry costs nothing.
      if (Number(entry.uncompressedSize) > maxBytes) {
        skip(`larger than ${maxBytes} bytes`)
        continue
      }
      const base = emojiNameFor(path, options.prefix)
      if (!base) {
        skip('no usable name (needs 2 or more letters, digits or underscores)')
        continue
      }
      const bytes = (await entry.getData(new Uint8ArrayWriter())) as Uint8Array
      if (bytes.byteLength > maxBytes) {
        skip(`larger than ${maxBytes} bytes`)
        continue
      }
      const mimeType = sniffImage(bytes)
      if (!mimeType) {
        skip('not a PNG, WebP or GIF')
        continue
      }
      const name = uniqueName(base, taken)
      taken.add(name)
      if (name !== base) result.renamed.push({ path, from: base, to: name })
      result.emojis.push({ path, name, mimeType, bytes, cid: await blobCid(bytes) })
    }
  } finally {
    await zip.close()
  }
  return result
}

/**
 * Reading one image file as a single emoji, named after the file. Takes the
 * file as a Blob, like `readEmojiArchive`. Images that don't pass the same
 * checks as a ZIP entry are listed as skipped, with the reason.
 */
export async function readEmojiImage(file: Blob, path: string, options: ReadOptions = {}): Promise<EmojiArchive> {
  const maxBytes = options.maxBytes ?? MAX_EMOJI_BYTES
  const result: EmojiArchive = { emojis: [], skipped: [], renamed: [] }
  const skip = (reason: string) => result.skipped.push({ path, reason })
  if (!IMAGE_EXTENSION.test(path)) {
    skip('not a PNG, WebP or GIF')
    return result
  }
  if (file.size > maxBytes) {
    skip(`larger than ${maxBytes} bytes`)
    return result
  }
  const name = emojiNameFor(path, options.prefix)
  if (!name) {
    skip('no usable name (needs 2 or more letters, digits or underscores)')
    return result
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const mimeType = sniffImage(bytes)
  if (!mimeType) {
    skip('not a PNG, WebP or GIF')
    return result
  }
  result.emojis.push({ path, name, mimeType, bytes, cid: await blobCid(bytes) })
  return result
}
