/**
 * Convert individual blocks from pub.leaflet.*, blog.pckt.*, and app.offprint.*
 * lexicons to Markdown strings.
 */

import { applyFacets, type FootnoteDef } from './facets.js'
import type {
  AnyBlock,
  // Leaflet
  TextBlock,
  HeaderBlock,
  BlockquoteBlock,
  CodeBlock,
  ImageBlock,
  BskyPostBlock,
  WebsiteBlock,
  OrderedListBlock,
  UnorderedListBlock,
  ListItem,
  ListItemContent,
  TableBlock,
  Facet,
  // Pckt
  PcktTextBlock,
  PcktHeadingBlock,
  PcktImageBlock,
  PcktBlockquoteBlock,
  PcktBulletListBlock,
  PcktOrderedListBlock,
  PcktListItem,
  // Offprint
  OffprintTextBlock,
  OffprintHeadingBlock,
  OffprintImageBlock,
  OffprintBlockquoteBlock,
  OffprintBulletListBlock,
  OffprintOrderedListBlock,
  OffprintListItem,
  OffprintTaskListBlock,
  OffprintTaskItem,
  OffprintCodeBlock,
  OffprintWebEmbedBlock,
  OffprintBlueskyPostBlock,
} from './types.js'

// ─────────────────────────────────────────────────────────────────────────────
// Public types
// ─────────────────────────────────────────────────────────────────────────────

export interface BlockResult {
  /** The Markdown string for this block. */
  markdown: string
  /** Footnote definitions collected while converting this block. */
  footnotes: FootnoteDef[]
}

// ─────────────────────────────────────────────────────────────────────────────
// Block dispatcher
// ─────────────────────────────────────────────────────────────────────────────

export function blockToMarkdown(block: AnyBlock): BlockResult {
  const type = block.$type

  // Extract platform and block type from $type
  // Patterns:
  // - "pub.leaflet.blocks.text" → ["pub.leaflet", "text"]
  // - "blog.pckt.block.text" → ["blog.pckt", "text"]
  // - "app.offprint.block.text" → ["app.offprint", "text"]
  const match = type.match(
    /^(pub\.leaflet|blog\.pckt|app\.offprint)\.(?:blocks?\.)?(\w+)$/,
  )
  if (!match) {
    return { markdown: `<!-- Unsupported block type: ${type} -->`, footnotes: [] }
  }

  const [, _platform, blockType] = match

  switch (blockType) {
    // ── Text ────────────────────────────────────────────────────────────────
    case 'text': {
      const b = block as TextBlock | PcktTextBlock | OffprintTextBlock
      const r = applyFacets(b.plaintext, b.facets)
      return { markdown: r.text, footnotes: r.footnotes }
    }

    // ── Heading ─────────────────────────────────────────────────────────────
    case 'header':
    case 'heading': {
      const b = block as HeaderBlock | PcktHeadingBlock | OffprintHeadingBlock
      // Offprint requires level; Leaflet/Pckt have optional level
      const level = Math.min(Math.max(b.level ?? 1, 1), 6)
      const r = applyFacets(b.plaintext, b.facets)
      return { markdown: `${'#'.repeat(level)} ${r.text}`, footnotes: r.footnotes }
    }

    // ── Blockquote ──────────────────────────────────────────────────────────
    case 'blockquote':
      return blockquoteToMarkdown(
        block as BlockquoteBlock | PcktBlockquoteBlock | OffprintBlockquoteBlock,
      )

    // ── Code block ──────────────────────────────────────────────────────────
    case 'code':
    case 'codeBlock': {
      const b = block as CodeBlock | OffprintCodeBlock
      // Leaflet uses plaintext, Offprint uses code
      const code = 'plaintext' in b ? b.plaintext : b.code
      const language = b.language ?? ''
      return { markdown: `\`\`\`${language}\n${code}\n\`\`\``, footnotes: [] }
    }

    // ── Table (Leaflet) ─────────────────────────────────────────────────────
    case 'table':
      return tableToMarkdown(block as TableBlock)

    // ── Horizontal rule ─────────────────────────────────────────────────────
    case 'horizontalRule':
      return { markdown: '---', footnotes: [] }

    // ── Image ───────────────────────────────────────────────────────────────
    case 'image':
      return imageToMarkdown(block as ImageBlock | PcktImageBlock | OffprintImageBlock)

    // ── Ordered list ────────────────────────────────────────────────────────
    case 'orderedList':
      return orderedListToMarkdown(
        block as OrderedListBlock | PcktOrderedListBlock | OffprintOrderedListBlock,
      )

    // ── Unordered/Bullet list ───────────────────────────────────────────────
    case 'unorderedList':
    case 'bulletList':
      return bulletListToMarkdown(
        block as UnorderedListBlock | PcktBulletListBlock | OffprintBulletListBlock,
      )

    // ── Task list (Offprint) ────────────────────────────────────────────────
    case 'taskList':
      return taskListToMarkdown(block as OffprintTaskListBlock)

    // ── Web embed / Website ─────────────────────────────────────────────────
    case 'webEmbed':
    case 'website': {
      const b = block as WebsiteBlock | OffprintWebEmbedBlock
      // Leaflet and Pckt records call it `src`; Offprint calls it `href`.
      const link = b as { src?: string; url?: string; href?: string }
      const url = link.src ?? link.url ?? link.href ?? ''
      const title = b.title
      const description = 'description' in b ? b.description : undefined
      if (!url) {
        const note = `${title ?? ''} <!-- Unsupported block: ${type} without an address -->`.trim()
        return { markdown: [note, description].filter(Boolean).join('\n\n'), footnotes: [] }
      }
      if (title) {
        let md = `[${title}](${url})`
        if (description) {
          md += `\n\n${description}`
        }
        return { markdown: md, footnotes: [] }
      }
      return { markdown: [url, description].filter(Boolean).join('\n\n'), footnotes: [] }
    }

    // ── Bluesky post ────────────────────────────────────────────────────────
    case 'bskyPost':
    case 'blueskyPost':
      return blueskyPostToMarkdown(block as BskyPostBlock | OffprintBlueskyPostBlock)

    // ── Button (Leaflet) ────────────────────────────────────────────────────
    case 'button': {
      const b = block as { text: string; url?: string }
      return {
        markdown: b.url ? `[${b.text}](${b.url})` : b.text,
        footnotes: [],
      }
    }

    // ── Math (Leaflet) ──────────────────────────────────────────────────────
    case 'math': {
      const b = block as { latex: string }
      return { markdown: `$$\n${b.latex}\n$$`, footnotes: [] }
    }

    // ── Iframe (Leaflet) ────────────────────────────────────────────────────
    case 'iframe': {
      const b = block as { url: string }
      return { markdown: `<iframe src="${b.url}"></iframe>`, footnotes: [] }
    }

    // ── Unsupported ─────────────────────────────────────────────────────────
    default:
      return { markdown: `<!-- Unsupported block: ${type} -->`, footnotes: [] }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Blockquote handlers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GFM table. Leaflet tables without a header row get a blank header, because
 * GFM requires one. Cell line breaks become `<br>` and literal pipes are escaped.
 */
function tableToMarkdown(block: TableBlock): BlockResult {
  const footnotes: FootnoteDef[] = []
  const rows = block.rows ?? []
  if (rows.length === 0) return { markdown: '', footnotes }

  const cellText = (cell: { plaintext: string; facets?: Facet[] } | undefined): string => {
    if (!cell) return ''
    const r = applyFacets(cell.plaintext, cell.facets)
    footnotes.push(...r.footnotes)
    return r.text.replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|')
  }

  const columnCount = Math.max(1, ...rows.map((row) => row.cells.length))
  const padRow = (cells: { plaintext: string; facets?: Facet[] }[]) =>
    Array.from({ length: columnCount }, (_, c) => cellText(cells[c]))
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`

  const hasHeader = block.headerRow === true
  const header = hasHeader ? padRow(rows[0].cells) : Array.from({ length: columnCount }, () => '')
  const body = (hasHeader ? rows.slice(1) : rows).map((row) => padRow(row.cells))

  const delimiter = Array.from({ length: columnCount }, (_, c) => {
    switch (block.columnAlignments?.[c]) {
      case 'center':
        return ':---:'
      case 'right':
        return '---:'
      default:
        return '---'
    }
  })

  const lines = [line(header), line(delimiter), ...body.map(line)]
  return { markdown: lines.join('\n'), footnotes }
}

function blockquoteToMarkdown(
  block: BlockquoteBlock | PcktBlockquoteBlock | OffprintBlockquoteBlock,
): BlockResult {
  const footnotes: FootnoteDef[] = []

  if ('plaintext' in block) {
    // Leaflet style: plaintext + facets
    const r = applyFacets(block.plaintext, block.facets)
    footnotes.push(...r.footnotes)
    return {
      markdown: r.text.split('\n').map((l) => `> ${l}`).join('\n'),
      footnotes,
    }
  }

  // Pckt/Offprint style: content array
  const parts: string[] = []
  for (const contentBlock of block.content) {
    const r = blockToMarkdown(contentBlock)
    parts.push(r.markdown)
    footnotes.push(...r.footnotes)
  }
  return {
    markdown: parts.join('\n').split('\n').map((l) => `> ${l}`).join('\n'),
    footnotes,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Image handlers
// ─────────────────────────────────────────────────────────────────────────────

function imageToMarkdown(
  block: ImageBlock | PcktImageBlock | OffprintImageBlock,
): BlockResult {
  // Leaflet image
  if ('image' in block) {
    return { markdown: `![${block.alt ?? ''}]()`, footnotes: [] }
  }

  // Pckt image with attrs
  if ('attrs' in block) {
    const { src, alt } = block.attrs
    return { markdown: `![${alt ?? ''}](${src})`, footnotes: [] }
  }

  // Offprint image with blob
  const alt = block.alt ?? ''
  // Blob reference - no public URL available without ATProto context
  return { markdown: `![${alt}]()`, footnotes: [] }
}

// ─────────────────────────────────────────────────────────────────────────────
// List handlers
// ─────────────────────────────────────────────────────────────────────────────

function orderedListToMarkdown(
  block: OrderedListBlock | PcktOrderedListBlock | OffprintOrderedListBlock,
): BlockResult {
  const footnotes: FootnoteDef[] = []
  const lines: string[] = []

  // Get start index
  const start =
    'startIndex' in block
      ? (block.startIndex ?? 1)
      : 'start' in block
        ? (block.start ?? 1)
        : 1

  // Determine item structure
  if ('children' in block) {
    // Leaflet or Offprint style
    const isLeaflet = block.$type === 'pub.leaflet.blocks.orderedList'

    if (isLeaflet) {
      leafletList((block as OrderedListBlock).children, start, '', lines, footnotes)
    } else {
      // Offprint: children have content + children
      function processOffprintItem(item: OffprintListItem, counter: number, depth: number): void {
        const indent = '  '.repeat(depth)
        const r = applyFacets(item.content.plaintext, item.content.facets)
        footnotes.push(...r.footnotes)
        lines.push(`${indent}${counter}. ${r.text}`)

        if (item.children && item.children.length > 0) {
          item.children.forEach((child, i) => processOffprintItem(child, i + 1, depth + 1))
        }
      }
      ;(block as OffprintOrderedListBlock).children.forEach((item, i) =>
        processOffprintItem(item, start + i, 0),
      )
    }
  } else {
    // Pckt style: content is listItem array, each with content array
    function processPcktItem(item: PcktListItem, counter: number, depth: number): void {
      const indent = '  '.repeat(depth)
      // First item in content array is the text
      const textBlock = item.content.find((c) => c.$type === 'blog.pckt.block.text') as
        | PcktTextBlock
        | undefined
      if (textBlock) {
        const r = applyFacets(textBlock.plaintext, textBlock.facets)
        footnotes.push(...r.footnotes)
        lines.push(`${indent}${counter}. ${r.text}`)
      }

      // Find nested lists
      const nestedOrdered = item.content.find(
        (c) => c.$type === 'blog.pckt.block.orderedList',
      ) as PcktOrderedListBlock | undefined
      const nestedBullet = item.content.find(
        (c) => c.$type === 'blog.pckt.block.bulletList',
      ) as PcktBulletListBlock | undefined

      if (nestedOrdered) {
        const nestedStart = nestedOrdered.start ?? 1
        nestedOrdered.content.forEach((child, i) =>
          processPcktItem(child, nestedStart + i, depth + 1),
        )
      } else if (nestedBullet) {
        nestedBullet.content.forEach((child) => {
          const nestedIndent = '  '.repeat(depth + 1)
          const childTextBlock = child.content.find(
            (c) => c.$type === 'blog.pckt.block.text',
          ) as PcktTextBlock | undefined
          if (childTextBlock) {
            const r = applyFacets(childTextBlock.plaintext, childTextBlock.facets)
            footnotes.push(...r.footnotes)
            lines.push(`${nestedIndent}- ${r.text}`)
          }
        })
      }
    }
    ;(block as PcktOrderedListBlock).content.forEach((item, i) =>
      processPcktItem(item, start + i, 0),
    )
  }

  return { markdown: lines.join('\n'), footnotes }
}

function bulletListToMarkdown(
  block: UnorderedListBlock | PcktBulletListBlock | OffprintBulletListBlock,
): BlockResult {
  const footnotes: FootnoteDef[] = []
  const lines: string[] = []

  // Determine item structure
  if ('children' in block) {
    // Leaflet or Offprint style
    const isLeaflet = block.$type === 'pub.leaflet.blocks.unorderedList'

    if (isLeaflet) {
      leafletList((block as UnorderedListBlock).children, null, '', lines, footnotes)
    } else {
      // Offprint: children have content + children
      function processOffprintItem(item: OffprintListItem, depth: number): void {
        const indent = '  '.repeat(depth)
        const r = applyFacets(item.content.plaintext, item.content.facets)
        footnotes.push(...r.footnotes)
        lines.push(`${indent}- ${r.text}`)

        if (item.children && item.children.length > 0) {
          item.children.forEach((child) => processOffprintItem(child, depth + 1))
        }
      }
      ;(block as OffprintBulletListBlock).children.forEach((item) =>
        processOffprintItem(item, 0),
      )
    }
  } else {
    // Pckt style: content is listItem array
    function processPcktBulletItem(item: PcktListItem, depth: number): void {
      const indent = '  '.repeat(depth)
      const textBlock = item.content.find((c) => c.$type === 'blog.pckt.block.text') as
        | PcktTextBlock
        | undefined
      if (textBlock) {
        const r = applyFacets(textBlock.plaintext, textBlock.facets)
        footnotes.push(...r.footnotes)
        lines.push(`${indent}- ${r.text}`)
      }

      // Find nested lists
      const nestedOrdered = item.content.find(
        (c) => c.$type === 'blog.pckt.block.orderedList',
      ) as PcktOrderedListBlock | undefined
      const nestedBullet = item.content.find(
        (c) => c.$type === 'blog.pckt.block.bulletList',
      ) as PcktBulletListBlock | undefined

      if (nestedOrdered) {
        const nestedStart = nestedOrdered.start ?? 1
        nestedOrdered.content.forEach((child, i) => {
          const nestedIndent = '  '.repeat(depth + 1)
          const childTextBlock = child.content.find(
            (c) => c.$type === 'blog.pckt.block.text',
          ) as PcktTextBlock | undefined
          if (childTextBlock) {
            const r = applyFacets(childTextBlock.plaintext, childTextBlock.facets)
            footnotes.push(...r.footnotes)
            lines.push(`${nestedIndent}${nestedStart + i}. ${r.text}`)
          }
        })
      } else if (nestedBullet) {
        nestedBullet.content.forEach((child) =>
          processPcktBulletItem(child, depth + 1),
        )
      }
    }
    ;(block as PcktBulletListBlock).content.forEach((item) =>
      processPcktBulletItem(item, 0),
    )
  }

  return { markdown: lines.join('\n'), footnotes }
}

/** A Leaflet list. `start` numbers an ordered list; `null` makes a bullet list. */
function leafletList(
  items: ListItem[],
  start: number | null,
  indent: string,
  lines: string[],
  footnotes: FootnoteDef[],
): void {
  items.forEach((item, i) => {
    const r = itemContentToMarkdown(item.content)
    footnotes.push(...r.footnotes)
    const marker = start === null ? '-' : `${start + i}.`
    lines.push(`${indent}${marker} ${r.markdown}`)
    // A child sits under the parent's text, so indent by the marker's width.
    const inner = indent + ' '.repeat(marker.length + 1)
    const nest = (children: ListItem[], from: number | null) => {
      // A list not starting at 1 cannot interrupt the line above it.
      if (from !== null && from !== 1) lines.push('')
      leafletList(children, from, inner, lines, footnotes)
    }
    // `children` continue the same kind of list; the other two switch kind.
    if (item.children?.length) nest(item.children, start === null ? null : 1)
    const ordered = item.orderedListChildren
    if (ordered?.children?.length) nest(ordered.children, ordered.startIndex ?? 1)
    if (item.unorderedListChildren?.children?.length) nest(item.unorderedListChildren.children, null)
  })
}

function taskListToMarkdown(block: OffprintTaskListBlock): BlockResult {
  const footnotes: FootnoteDef[] = []
  const lines: string[] = []

  function processItems(items: OffprintTaskItem[], depth: number): void {
    const indent = '  '.repeat(depth)
    for (const item of items) {
      const r = applyFacets(item.content.plaintext, item.content.facets)
      footnotes.push(...r.footnotes)
      const checkbox = item.checked ? '[x]' : '[ ]'
      lines.push(`${indent}- ${checkbox} ${r.text}`)
      if (item.children && item.children.length > 0) {
        processItems(item.children, depth + 1)
      }
    }
  }

  processItems(block.children, 0)
  return { markdown: lines.join('\n'), footnotes }
}

// ─────────────────────────────────────────────────────────────────────────────
// Leaflet list item content helper
// ─────────────────────────────────────────────────────────────────────────────

function itemContentToMarkdown(content: ListItemContent): BlockResult {
  const footnotes: FootnoteDef[] = []

  if (content.$type === 'pub.leaflet.blocks.image') {
    return { markdown: `![${content.alt ?? ''}]()`, footnotes }
  }

  // text or header — both have plaintext + facets
  const r = applyFacets(content.plaintext, content.facets)
  footnotes.push(...r.footnotes)
  return { markdown: r.text, footnotes }
}

// ─────────────────────────────────────────────────────────────────────────────
// Bluesky post handler
// ─────────────────────────────────────────────────────────────────────────────

function blueskyPostToMarkdown(
  block: BskyPostBlock | OffprintBlueskyPostBlock,
): BlockResult {
  // Offprint calls its strongRef `post`; Leaflet records call it `postRef`.
  const ref = (block as { post?: { uri: string }; postRef?: { uri: string } })
  const strongRef = ref.post ?? ref.postRef
  if (strongRef) {
    const { uri } = strongRef
    // Convert at:// URI to web URL
    const webUrl = uri.startsWith('at://')
      ? `https://bsky.app/profile/${uri.replace(/^at:\/\//, '').replace(/\/[^/]+\/([^/]+)$/, '/post/$1')}`
      : uri
    return {
      markdown: `> [View Bluesky post](${webUrl})`,
      footnotes: [],
    }
  }

  // Leaflet style
  const { uri: plain, did } = block as BskyPostBlock
  const uri = plain ?? did ?? ''
  const webUrl = uri.startsWith('at://')
    ? `https://bsky.app/profile/${uri.replace(/^at:\/\//, '').replace(/\/[^/]+\/([^/]+)$/, '/post/$1')}`
    : uri
  return {
    markdown: webUrl
      ? `> [View Bluesky post](${webUrl})`
      : `<!-- Bluesky post embed (no URI available) -->`,
    footnotes: [],
  }
}
