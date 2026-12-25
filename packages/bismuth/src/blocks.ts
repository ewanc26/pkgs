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

/** A list item from any platform, ready to print. */
interface ListNode {
  text: string
  /** Further paragraphs and nested lists, in the order they were written. */
  children: (string | NestedList)[]
}

interface NestedList {
  /** The first number of an ordered list; `null` makes a bullet list. */
  start: number | null
  items: ListNode[]
}

function orderedListToMarkdown(
  block: OrderedListBlock | PcktOrderedListBlock | OffprintOrderedListBlock,
): BlockResult {
  const footnotes: FootnoteDef[] = []

  // Get start index
  const start =
    'startIndex' in block
      ? (block.startIndex ?? 1)
      : 'start' in block
        ? (block.start ?? 1)
        : 1

  const items =
    'children' in block
      ? block.$type === 'pub.leaflet.blocks.orderedList'
        ? leafletNodes((block as OrderedListBlock).children, true, footnotes)
        : offprintNodes((block as OffprintOrderedListBlock).children, true, footnotes)
      : pcktNodes((block as PcktOrderedListBlock).content, footnotes)

  return { markdown: renderList({ start, items }, ''), footnotes }
}

function bulletListToMarkdown(
  block: UnorderedListBlock | PcktBulletListBlock | OffprintBulletListBlock,
): BlockResult {
  const footnotes: FootnoteDef[] = []

  const items =
    'children' in block
      ? block.$type === 'pub.leaflet.blocks.unorderedList'
        ? leafletNodes((block as UnorderedListBlock).children, false, footnotes)
        : offprintNodes((block as OffprintBulletListBlock).children, false, footnotes)
      : pcktNodes((block as PcktBulletListBlock).content, footnotes)

  return { markdown: renderList({ start: null, items }, ''), footnotes }
}

function renderList({ start, items }: NestedList, indent: string): string {
  const lines: string[] = []
  items.forEach((item, i) => {
    const marker = start === null ? '-' : `${start + i}.`
    // A child sits under the parent's text, so indent by the marker's width.
    const inner = indent + ' '.repeat(marker.length + 1)
    const indented = (text: string) => text.split('\n').map((line) => inner + line)
    const [first = '', ...rest] = item.text.split('\n')
    lines.push(`${indent}${marker} ${first}`, ...rest.map((line) => inner + line))
    // Whether the line above is text, which some list openings would run into.
    let afterText = item.text !== ''
    for (const child of item.children) {
      if (typeof child === 'string') {
        lines.push('', ...indented(child))
        afterText = true
      } else {
        // A list not starting at 1 cannot interrupt text, and a bare `-` under
        // text makes it a heading. After a bare marker a blank line would
        // instead end the parent item.
        const opensBadly = (child.start !== null && child.start !== 1) || !child.items[0].text
        if (afterText && opensBadly) lines.push('')
        lines.push(renderList(child, inner))
        afterText = true
      }
    }
  })
  return lines.join('\n')
}

/** Leaflet: `children` continue the same kind of list; the other two switch kind. */
function leafletNodes(items: ListItem[], ordered: boolean, footnotes: FootnoteDef[]): ListNode[] {
  return items.map((item) => {
    const r = itemContentToMarkdown(item.content)
    footnotes.push(...r.footnotes)
    const lists: NestedList[] = []
    if (item.children?.length) {
      lists.push({ start: ordered ? 1 : null, items: leafletNodes(item.children, ordered, footnotes) })
    }
    const numbered = item.orderedListChildren
    if (numbered?.children?.length) {
      lists.push({ start: numbered.startIndex ?? 1, items: leafletNodes(numbered.children, true, footnotes) })
    }
    const bullets = item.unorderedListChildren
    if (bullets?.children?.length) {
      lists.push({ start: null, items: leafletNodes(bullets.children, false, footnotes) })
    }
    return { text: r.markdown, children: lists }
  })
}

/** Offprint: each item has its text and, optionally, children of the same kind. */
function offprintNodes(items: OffprintListItem[], ordered: boolean, footnotes: FootnoteDef[]): ListNode[] {
  return items.map((item) => {
    const r = applyFacets(item.content.plaintext, item.content.facets)
    footnotes.push(...r.footnotes)
    const lists = item.children?.length
      ? [{ start: ordered ? 1 : null, items: offprintNodes(item.children, ordered, footnotes) }]
      : []
    return { text: r.text, children: lists }
  })
}

/** Pckt: each item is a run of blocks, any of which may be a list. */
function pcktNodes(items: PcktListItem[], footnotes: FootnoteDef[]): ListNode[] {
  return items.map((item) => {
    const node: ListNode = { text: '', children: [] }
    for (const child of item.content) {
      if (child.$type === 'blog.pckt.block.orderedList') {
        const list = child as PcktOrderedListBlock
        const items = pcktNodes(list.content, footnotes)
        if (items.length) node.children.push({ start: list.start ?? 1, items })
      } else if (child.$type === 'blog.pckt.block.bulletList') {
        const list = child as PcktBulletListBlock
        const items = pcktNodes(list.content, footnotes)
        if (items.length) node.children.push({ start: null, items })
      } else {
        const r = blockToMarkdown(child)
        footnotes.push(...r.footnotes)
        if (!r.markdown) continue
        if (!node.text && !node.children.length) node.text = r.markdown
        else node.children.push(r.markdown)
      }
    }
    return node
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
      const [first = '', ...rest] = r.text.split('\n')
      lines.push(`${indent}- ${checkbox} ${first}`, ...rest.map((line) => `${indent}  ${line}`))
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
