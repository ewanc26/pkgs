/** Convert any record Bismuth knows to Markdown, chosen by its `$type`. Runs in the browser. */

import { resolvePcktContent, type BlobResolver } from './blob.js'
import {
  contentToMarkdown,
  documentToMarkdown,
  offprintContentToMarkdown,
  pcktContentToMarkdown,
  type ConvertOptions,
} from './convert.js'
import type { LeafletContent, OffprintContent, PcktContent, StandardDocument } from './types.js'

export interface RecordOptions extends ConvertOptions {
  /** Whose repository Pckt blob content comes from. */
  sourceDid?: string
  /** How to fetch Pckt blob content. Without one, such content is an error. */
  blobResolver?: BlobResolver
}

export interface RecordResult {
  markdown: string
  /** Set when some or all of the content could not be converted. */
  warning?: string
}

type Typed = { $type?: unknown }

async function body(content: Typed, opts: RecordOptions): Promise<string | null> {
  switch (content.$type) {
    case 'pub.leaflet.content':
      return contentToMarkdown(content as LeafletContent, opts)
    case 'app.offprint.content':
      return offprintContentToMarkdown(content as OffprintContent, opts)
    case 'blog.pckt.content': {
      const pckt = content as PcktContent
      if (!pckt.items?.length && pckt.blob) {
        if (!opts.blobResolver || !opts.sourceDid) {
          throw new Error('This Pckt content is stored in a separate blob, which needs its account to download.')
        }
        const items = await resolvePcktContent({ ...pckt, items: undefined }, opts.sourceDid, opts.blobResolver)
        return pcktContentToMarkdown({ ...pckt, items }, opts.sourceDid, opts)
      }
      return pcktContentToMarkdown({ ...pckt, items: pckt.items ?? [] }, opts.sourceDid, opts)
    }
    default:
      return null
  }
}

/**
 * Convert a `site.standard.document` (whatever platform wrote its content) or a
 * bare Leaflet, Pckt or Offprint content object.
 */
export async function recordToMarkdown(value: unknown, opts: RecordOptions = {}): Promise<RecordResult> {
  if (!value || typeof value !== 'object') throw new Error('This is not a JSON object.')
  let record = value as Record<string, unknown>
  // A saved `getRecord` response wraps the record in `value`.
  if (!record.$type && typeof record.uri === 'string' && record.value && typeof record.value === 'object') {
    record = record.value as Record<string, unknown>
  }

  const isDocument =
    record.$type === 'site.standard.document' ||
    (!record.$type && typeof record.title === 'string' && typeof record.site === 'string')

  if (!isDocument) {
    const markdown = await body(record, opts)
    if (markdown === null) {
      throw new Error('Bismuth has no converter for this record type.')
    }
    return result(markdown)
  }

  const doc = record as unknown as StandardDocument
  const parts: string[] = []
  if (opts.frontmatter) {
    parts.push(documentToMarkdown({ ...doc, content: undefined, textContent: undefined }, opts))
  }

  let warning: string | undefined
  const converted = doc.content ? await body(doc.content as Typed, opts) : null
  // Comments and page breaks alone are not a body.
  const readable = converted
    ?.replace(/<!--[\s\S]*?-->/g, '')
    .split(opts.pageBreak ?? '\n\n---\n\n')
    .join('')
    .replace(/^-{3,}$/gm, '')
    // Nor are list markers with nothing after them.
    .replace(/^\s*(?:-|\d+\.)(?=\s|$)/gm, '')
    .trim()
  if (converted && readable) {
    parts.push(converted)
  } else if (doc.textContent) {
    if (converted?.includes('<!--')) parts.push(converted)
    parts.push(doc.textContent)
    if (doc.content) warning = 'The content could not be converted: only the plain text was kept.'
  } else {
    if (converted?.includes('<!--')) parts.push(converted)
    warning = doc.content
      ? 'The content could not be converted and there is no plain text: the file has no readable body.'
      : 'This document has no content.'
  }

  return result(parts.join('\n\n'), warning)
}

/** Block converters mark what they drop with a comment; say so. */
function result(markdown: string, warning?: string): RecordResult {
  const dropped = /<!-- (Unsupported|Unknown page type|Canvas page|Bluesky post embed \()/.test(markdown)
  return {
    markdown,
    warning: warning ?? (dropped ? 'Some blocks could not be converted: the file marks them with comments.' : undefined),
  }
}
