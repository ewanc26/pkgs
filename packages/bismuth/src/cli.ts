/**
 * bismuth CLI: convert ATProto rich-text documents to Markdown, or fetch every
 * document in a publication. Flags, help, prompts and output are the same as
 * every croft.click CLI (`@ewanc26/tui`); only the options differ.
 */

import { readFile, writeFile } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { CliUsageError, runCli, takeTuiCommand, standardOptions, type CliSpec, type CliValues } from '@ewanc26/tui/cli'
import { log } from '@ewanc26/tui/log'
import { isNonInteractive } from '@ewanc26/tui/prompt'
import { startTui, stopTui } from '@ewanc26/tui/session'
import {
  documentToMarkdown,
  contentToMarkdown,
  pcktContentToMarkdown,
  offprintContentToMarkdown,
} from './convert.js'
import { fetchPublication } from './fetch.js'
import { FORMATS } from './offerings.js'
import { runWizard } from './wizard.js'
import type {
  StandardDocument,
  LeafletContent,
  PcktContent,
  OffprintContent,
} from './types.js'

// Injected by tsup at build time.
const version = __BISMUTH_VERSION__

const formats = FORMATS.map((f) => f.value).join(', ')

export const spec: CliSpec = {
  name: 'bismuth',
  summary: `Convert ATProto rich-text documents to Markdown (${formats})`,
  usage: ['[options] [file]', 'fetch --did <did> --rkey <rkey> [options]', 'tui'],
  allowPositionals: true,
  options: [
    { name: 'frontmatter', short: 'f', type: 'boolean', description: 'Start the Markdown with YAML front matter from the document' },
    { name: 'page-break', short: 'p', type: 'string', value: 'text', description: 'Put this between pages (default "\\n\\n---\\n\\n")' },
    { name: 'did', type: 'string', value: 'did', description: 'Whose repository Pckt images come from' },
    standardOptions.output('Write the Markdown to this file instead of the terminal'),
  ],
  examples: [
    { note: 'Convert a Standard.site document, with front matter', command: 'bismuth -f doc.json' },
    { note: 'Pipe from another command', command: 'cat doc.json | bismuth -f > post.md' },
    { note: 'Pckt content, with its images', command: 'bismuth --did did:plc:abc123 pckt-post.json' },
    { note: 'Fetch every document in a publication', command: 'bismuth fetch --did did:plc:abc123 --rkey 3mfyq5mpohw25' },
  ],
  notes: [
    `bismuth fetch: saves every document in a publication as Markdown (see bismuth fetch --help).`,
    'Without a file, bismuth reads JSON piped to it.',
    'Run bismuth with no arguments in a terminal to be asked what to convert.',
    'bismuth tui, on its own, asks the same questions on the whole screen; the Markdown is then written as plain text, as bismuth writes it.',
  ],
}

export const fetchSpec: CliSpec = {
  name: 'bismuth fetch',
  summary: 'Save every document in a Standard.site publication as Markdown, named {rkey}.md',
  usage: ['--did <did> --rkey <rkey> [options]'],
  options: [
    { name: 'did', type: 'string', value: 'did', description: 'Whose repository the publication is in (required)' },
    { name: 'rkey', type: 'string', value: 'rkey', description: 'Record key of the publication (required)' },
    { ...standardOptions.output('Folder to save into (default ~/Downloads)'), value: 'dir', aliases: ['output-dir'] },
    { name: 'frontmatter', short: 'f', type: 'boolean', description: 'Include YAML front matter (the default)' },
    { name: 'no-frontmatter', type: 'boolean', description: 'Leave out the front matter' },
    { name: 'pds', type: 'string', value: 'url', description: 'Use this PDS instead of looking it up' },
  ],
  examples: [
    { note: 'Fetch into a folder', command: 'bismuth fetch --did did:plc:abc123 --rkey 3mfyq5mpohw25 -o ./posts' },
  ],
}

const str = (values: CliValues, name: string) => (typeof values[name] === 'string' ? (values[name] as string) : undefined)

async function convert({ values, positionals }: { values: CliValues; positionals: string[] }): Promise<void> {
  let raw: string
  const file = positionals[0]
  if (file) {
    raw = await readFile(file, 'utf-8').catch((err: unknown) => {
      throw new Error(`Cannot read "${file}": ${(err as Error).message}`)
    })
  } else if (process.stdin.isTTY) {
    throw new CliUsageError('Give a file to convert (bismuth doc.json) or pipe JSON in (cat doc.json | bismuth).')
  } else {
    raw = await readStdin()
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    throw new Error(`That isn’t valid JSON: ${(err as Error).message}`)
  }

  const opts = { frontmatter: values.frontmatter === true, pageBreak: str(values, 'page-break') }
  let markdown: string
  if (isStandardDocument(parsed)) markdown = documentToMarkdown(parsed, opts)
  else if (isLeafletContent(parsed)) markdown = contentToMarkdown(parsed, opts)
  else if (isPcktContent(parsed)) markdown = await pcktContentToMarkdown(parsed, str(values, 'did'), opts)
  else if (isOffprintContent(parsed)) markdown = offprintContentToMarkdown(parsed, opts)
  else throw new Error(`bismuth converts ${formats}; this JSON has no "$type" matching one of them.`)

  const output = str(values, 'output')
  if (output) {
    await writeFile(output, markdown, 'utf-8').catch((err: unknown) => {
      throw new Error(`Cannot write "${output}": ${(err as Error).message}`)
    })
    return log.success(`Wrote ${output}`)
  }
  // The reader may close the pipe early (e.g. `| head`); that is not an error.
  const onPipeError = (err: NodeJS.ErrnoException) => {
    if (err.code !== 'EPIPE') throw err
  }
  process.stdout.once('error', onPipeError)
  process.stdout.write(markdown.endsWith('\n') ? markdown : `${markdown}\n`)
  process.stdout.removeListener('error', onPipeError)
}

async function fetch({ values }: { values: CliValues }): Promise<void> {
  const did = str(values, 'did')
  const rkey = str(values, 'rkey')
  if (!did || !rkey) throw new CliUsageError('--did and --rkey are required.')
  const outputDir = str(values, 'output') ?? join(homedir(), 'Downloads')
  const results = await fetchPublication({
    did,
    rkey,
    outputDir,
    // -f wins; otherwise front matter is on unless --no-frontmatter.
    frontmatter: values.frontmatter === true || values['no-frontmatter'] !== true,
    pdsEndpoint: str(values, 'pds'),
  })
  if (results.length === 0) return log.info('No documents found for this publication.')
  log.success(`Fetched ${results.length} document${results.length === 1 ? '' : 's'} to ${outputDir}:`)
  for (const r of results) log.info(`  ${r.rkey}  ${r.title}`)
}

// What may follow `tui`: nothing that says what to convert.
const WITH_TUI = new Set(['-h', '--help', '--version', '--no-tui', '--non-interactive'])

export async function runCLI(args: string[] = process.argv.slice(2)): Promise<void> {
  const command = takeTuiCommand(args)
  let { argv } = command
  // The full screen is for the questions: anything given with it would be half used.
  if (command.fullScreen && argv.some((arg) => !WITH_TUI.has(arg))) {
    console.error('bismuth: bismuth tui takes no file or options; it asks for them. Leave out "tui" to use them.')
    process.exitCode = 2
    return
  }
  // Nothing to do and a person at the terminal: ask, then run what they chose.
  if (argv.length === 0 && process.stdin.isTTY && !isNonInteractive()) {
    await startTui(command.fullScreen ? { fullScreen: true, title: 'Bismuth' } : {})
    try {
      argv = await runWizard()
    } finally {
      await stopTui() // the Markdown prints as plain text
    }
  }
  if (argv[0] === 'fetch') return runCli({ ...fetchSpec, version }, fetch, argv.slice(1))
  return runCli({ ...spec, version }, convert, argv)
}

/** @deprecated Use runCLI. */
export const main = runCLI

// ─── Type guards ──────────────────────────────────────────────────────────────

function isStandardDocument(v: unknown): v is StandardDocument {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  // $type is optional on the type but we want to distinguish the two shapes.
  if (r['$type'] && r['$type'] !== 'site.standard.document') return false
  return typeof r['title'] === 'string' && typeof r['site'] === 'string'
}

function isLeafletContent(v: unknown): v is LeafletContent {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  return r['$type'] === 'pub.leaflet.content' && Array.isArray(r['pages'])
}

function isPcktContent(v: unknown): v is PcktContent {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  return r['$type'] === 'blog.pckt.content'
}

function isOffprintContent(v: unknown): v is OffprintContent {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  return r['$type'] === 'app.offprint.content' && Array.isArray(r['items'])
}

// ─── Stdin helper ─────────────────────────────────────────────────────────────

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    const stream = createReadStream('/dev/stdin')
    stream.on('data', (chunk) => chunks.push(Buffer.from(chunk as Buffer)))
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')))
    stream.on('error', reject)
  })
}
