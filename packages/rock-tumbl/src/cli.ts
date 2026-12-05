/**
 * rock-tumbl CLI
 *
 * Converts a Tumblr blog export into site.standard.document values, with an
 * optional dry-run preview and authenticated publishing to Standard.site.
 *
 * Usage:
 *   rock-tumbl --input <archive.zip|export-dir> --site <publication-url|at-uri> [options]
 *
 * Examples:
 *   rock-tumbl --input export.zip --site https://myblog.croft.click --dry-run
 *   rock-tumbl --login --handle you.bsky.social
 *   rock-tumbl --input export.zip --site https://myblog.croft.click --publish
 *   rock-tumbl --input export.zip --site https://myblog.croft.click \
 *     --publish --create-publication --publication-name "My Tumblr archive" \
 *     --upload-media
 */

import { parseArgs } from 'node:util'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { detectLayout, parseArchive } from './archive.js'
import { convertArchive, validateSite } from './convert.js'
import { rewriteMediaReferences, uploadArchiveMedia } from './media.js'
import { normalizePublicationUrl, publicationWellKnownBody, publicationWellKnownPath } from './publication.js'
import { StandardSitePublisher } from './publisher.js'
import { accountName, listAccounts, oauth, signIn } from './auth.js'
import type { ConvertOptions } from './types.js'
import { startTui, stopTui, exit, waitCallbacks } from '@ewanc26/tui/session'
import { runWizard } from './wizard.js'

interface CliArgs {
  help?: boolean
  input?: string
  site?: string
  output?: string
  publish?: boolean
  dryRun?: boolean
  includePrivate?: boolean
  createPublication?: boolean
  publicationName?: string
  publicationDescription?: string
  wellKnownOut?: string
  uploadMedia?: boolean
  maxMediaBytes?: string
  handle?: string
  /** No longer supported; parsed only to say so. */
  password?: string
  /** No longer supported; parsed only to say so. */
  service?: string
  login?: boolean
  logout?: boolean
  nonInteractive?: boolean
  version?: boolean
}

const PKG_VERSION = '0.1.0'

function parseCliArgs(argv: string[]): CliArgs {
  const { values } = parseArgs({
    args: argv,
    options: {
      input: { type: 'string', short: 'i' },
      site: { type: 'string', short: 's' },
      output: { type: 'string', short: 'o' },
      publish: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      'include-private': { type: 'boolean', default: false },
      'create-publication': { type: 'boolean', default: false },
      'publication-name': { type: 'string' },
      'publication-description': { type: 'string' },
      'well-known-out': { type: 'string' },
      'upload-media': { type: 'boolean', default: false },
      'max-media-bytes': { type: 'string' },
      handle: { type: 'string' },
      password: { type: 'string' },
      service: { type: 'string' },
      login: { type: 'boolean', default: false },
      logout: { type: 'boolean', default: false },
      'non-interactive': { type: 'boolean', default: false },
      'no-tui': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', default: false },
    },
    allowPositionals: false,
    strict: true,
  })
  return {
    input: values.input as string | undefined,
    site: values.site as string | undefined,
    output: values.output as string | undefined,
    publish: values.publish as boolean,
    dryRun: values['dry-run'] as boolean,
    includePrivate: values['include-private'] as boolean,
    createPublication: values['create-publication'] as boolean,
    publicationName: values['publication-name'] as string | undefined,
    publicationDescription: values['publication-description'] as string | undefined,
    wellKnownOut: values['well-known-out'] as string | undefined,
    uploadMedia: values['upload-media'] as boolean,
    maxMediaBytes: values['max-media-bytes'] as string | undefined,
    handle: values.handle as string | undefined,
    password: values.password as string | undefined,
    service: values.service as string | undefined,
    login: values.login as boolean,
    logout: values.logout as boolean,
    nonInteractive: values['non-interactive'] as boolean,
    help: values.help as boolean,
    version: values.version as boolean,
  }
}

function printHelp(): void {
  console.log(`
rock-tumbl — Convert Tumblr exports to Standard.site documents

Usage:
  rock-tumbl --input <archive.zip|export-dir> --site <publication-url|at-uri> [options]

Arguments:
  --input, -i  Path to a Tumblr export ZIP or extracted directory (required)
  --site, -s   Publication URL, or an existing publication AT URI, used as the
               document site (required)

Publication options:
  --create-publication          Create a new site.standard.publication record
                                using --site as its URL (requires --publish)
  --publication-name NAME       Publication name (required with
                                --create-publication)
  --publication-description TXT  Publication description
  --well-known-out FILE         Write the .well-known verification body to FILE
  --upload-media                Upload referenced local media to the PDS and
                                rewrite document links (requires --publish)
  --max-media-bytes N           Skip media files larger than N bytes
                                (default: 5242880, i.e. 5 MiB)

Options:
  --output, -o FILE     Write converted documents as JSON to FILE
  --publish             Publish documents to Standard.site after conversion
  --dry-run             Preview what would be published without writing records
  --include-private     Include private/draft posts (excluded by default)
  --handle HANDLE       Account to publish as (or ATPROTO_HANDLE). Signs in
                        through your browser the first time; later runs reuse
                        the saved sign-in
  --login               Sign in through your browser and exit (with --handle)
  --logout              Forget the saved sign-in (choose one with --handle)
  --non-interactive     Never prompt; plain text output
  --no-tui              Plain text output instead of the terminal interface
  -h, --help            Show this help message
  --version             Print version and exit

Examples:
  rock-tumbl --input export.zip --site https://blog.example.com --dry-run
  rock-tumbl --input export/ --site https://blog.example.com --output posts.json
  rock-tumbl --input export.zip --site https://blog.example.com --publish \\
    --create-publication --publication-name "My blog" --upload-media
  rock-tumbl --input export.zip \\
    --site at://did:plc:abc123/site.standard.publication/3abc --publish

Run rock-tumbl with no arguments in a terminal to be asked for everything.

Authentication:
  Sign in once with --login --handle HANDLE; it opens your browser. The sign-in
  is saved at ~/.ewanc26/rock-tumbl/oauth.json and refreshes automatically, so
  later runs, including non-interactive ones, need no password.
`.trim())
}

async function fail(message: string): Promise<never> {
  console.error(`Error: ${message}`)
  return exit(1)
}

export async function runCLI(argv: string[] = process.argv.slice(2)): Promise<void> {
  let args = parseCliArgs(argv)

  if (args.version) {
    console.log(PKG_VERSION)
    return
  }

  if (args.help) {
    printHelp()
    return
  }

  if (args.password !== undefined || args.service !== undefined) {
    return fail(
      'app passwords are no longer supported (--password, --service). ' +
        'Sign in through your browser once with: rock-tumbl --login --handle <your.handle>',
    )
  }
  if (process.env.ATPROTO_APP_PASSWORD) {
    console.warn('Ignoring ATPROTO_APP_PASSWORD: rock-tumbl now signs in through your browser (--login).')
  }

  // Signing in from a script or CI can't open a browser and wait for it.
  const interactive = !args.nonInteractive && !process.env.CI
  const givenHandle = args.handle ?? process.env.ATPROTO_HANDLE

  if (args.login) {
    if (!givenHandle) return fail('--login needs --handle <your.handle>')
    // Asked for explicitly, so a browser sign-in is expected even under CI.
    const session = await signIn(givenHandle, true)
    console.log(`Signed in as ${session.handle ?? session.did}`)
    return
  }

  if (args.logout) {
    const removed = await oauth.logout(givenHandle)
    console.log(removed ? `Signed out ${givenHandle ?? removed}` : 'No saved sign-in found')
    return
  }

  let publishing = false
  let stopping = false
  const tui = await startTui({
    // While publishing, Ctrl+C stops after the document in flight.
    onInterrupt: () => publishing && (stopping = true),
  })
  const guided = Boolean(tui && !args.input && !args.site)
  if (tui && guided) args = parseCliArgs(await runWizard(tui))

  if (!args.input || !args.site) {
    console.error('Error: --input and --site are required')
    printHelp()
    return exit(1)
  }

  validateSite(args.site)

  if (args.createPublication) {
    if (!args.publish) return fail('--create-publication requires --publish')
    if (!args.publicationName) return fail('--publication-name is required with --create-publication')
    if (args.site.startsWith('at://')) {
      return fail('--site must be the publication URL when using --create-publication')
    }
  }

  if (args.uploadMedia && !args.publish) return fail('--upload-media requires --publish')

  // Choose the account to publish as: the saved sign-in, or a handle to sign in with.
  let handle = args.handle ?? process.env.ATPROTO_HANDLE
  let publishAs = handle
  if (args.publish && !handle) {
    const accounts = await listAccounts()
    const only = accounts.length === 1 ? accounts[0]! : null
    if (only && (!tui || (await tui.confirm(`Publish as ${accountName(only)}?`, true)))) {
      handle = only.did
      publishAs = accountName(only)
    } else if (tui) {
      handle = (
        await tui.input('Handle to publish as (signs in through your browser):', {
          validate: (answer) => (answer.trim() ? null : 'Enter your handle'),
        })
      ).trim()
      publishAs = handle
    } else {
      return fail('not signed in, or several accounts are. Pass --handle <your.handle>.')
    }
  }

  let maxMediaBytes: number | undefined
  if (args.maxMediaBytes !== undefined) {
    const parsed = Number(args.maxMediaBytes)
    if (!Number.isInteger(parsed) || parsed <= 0) {
      return fail('--max-media-bytes must be a positive integer')
    }
    maxMediaBytes = parsed
  }

  console.log(`rock-tumbl — scanning ${args.input}…`)
  const detection = await detectLayout(args.input)
  console.log(`  Layout:   ${detection.layout}`)
  console.log(`  Entries:  ${detection.entryCount}`)
  if (detection.hasMedia) console.log('  Media:    present')

  const archive = await parseArchive(args.input, { includePrivate: args.includePrivate })
  console.log(`  Posts:    ${archive.posts.length}`)
  if (archive.warnings.length) {
    console.log(`  Warnings: ${archive.warnings.length}`)
    for (const w of archive.warnings.slice(0, 5)) console.log(`    - ${w}`)
  }

  if (archive.posts.length === 0) {
    console.log('\nNo posts to import.')
    return stopTui()
  }

  if (tui && guided && args.publish) {
    const question = `Publish ${archive.posts.length} post(s) as ${publishAs}?`
    if (!(await tui.confirm(question, false))) {
      console.log('Nothing was published.')
      return stopTui()
    }
  }

  let documentSite = args.site
  let publisher: StandardSitePublisher | undefined

  if (args.publish) {
    publishing = true
    const countdown = waitCallbacks(() => stopping)
    publisher = new StandardSitePublisher({
      isCancelled: () => stopping,
      retryNow: countdown.retryNow,
      onWait: (wait) => {
        if (wait.remainingSeconds === wait.totalWaitSeconds) {
          console.log(`  [warn] ${wait.reason}. Resuming at ${new Date(wait.resumeAt).toLocaleTimeString()}.`)
        }
        countdown.onWait(wait)
      },
      session: (await signIn(handle, interactive)).session,
      onLog: (level, msg) => console.log(`  [${level}] ${msg}`),
    })
    await publisher.connect()

    if (args.createPublication) {
      const publication = await publisher.createPublication(
        {
          url: normalizePublicationUrl(args.site),
          name: args.publicationName!,
          description: args.publicationDescription,
        },
        args.dryRun ?? false,
      )
      documentSite = publication.uri

      const wellKnownPath = publicationWellKnownPath(args.site)
      const wellKnownBody = publicationWellKnownBody(publication.uri)
      console.log(`\nPublication: ${publication.uri}`)
      console.log(`Verify ${normalizePublicationUrl(args.site)} by serving ${wellKnownPath}:`)
      console.log(wellKnownBody.trimEnd())

      if (args.wellKnownOut) {
        await mkdir(dirname(args.wellKnownOut), { recursive: true })
        await writeFile(args.wellKnownOut, wellKnownBody, 'utf-8')
        console.log(`  Wrote verification body to ${args.wellKnownOut}`)
      }
    }

    if (args.uploadMedia) {
      if (args.dryRun) {
        console.log('\n[DRY RUN] Skipping media uploads; document links stay relative.')
      } else {
        console.log(`\nUploading media referenced by ${archive.posts.length} post(s)…`)
        const media = await uploadArchiveMedia(publisher, args.input, archive.posts, {
          maxBytes: maxMediaBytes,
          onLog: (level, msg) => console.log(`  [${level}] ${msg}`),
          onProgress: (done, total) => {
            tui?.progress({ label: 'Media', done, total })
            if (done === total || done % 25 === 0) {
              console.log(`  Media:    ${done}/${total} processed`)
            }
          },
        })
        console.log(`  Uploaded: ${media.uploaded} (${media.bytes} bytes)`)
        if (media.skipped) console.log(`  Skipped:  ${media.skipped} (too large)`)
        if (media.failed) console.log(`  Failed:   ${media.failed}`)
        for (const post of archive.posts) {
          if (post.body) post.body = rewriteMediaReferences(post.body, media.urlByPath)
        }
      }
    }
  }

  const convertOptions: ConvertOptions = {
    site: documentSite,
    includePrivate: args.includePrivate,
  }

  const result = convertArchive(archive.posts, convertOptions)
  console.log(`  Converted: ${result.documents.length}`)
  console.log(`  Skipped:   ${result.skipped}`)
  if (result.errors.length) {
    console.log(`  Errors:    ${result.errors.length}`)
    for (const e of result.errors.slice(0, 5)) console.log(`    - ${e.message}`)
  }
  if (result.warnings.length) {
    console.log(`  Warn:      ${result.warnings.length}`)
    for (const w of result.warnings.slice(0, 5)) console.log(`    - ${w}`)
  }

  if (args.output) {
    await writeFile(args.output, JSON.stringify(result.documents, null, 2), 'utf-8')
    console.log(`  Output:    ${args.output}`)
  }

  if (args.publish) {
    if (result.documents.length === 0) {
      console.log('\nNo documents to publish.')
      return stopTui()
    }
    console.log(`\nPublishing ${result.documents.length} document(s) to ${documentSite}…`)

    let published = 0
    let failed = 0
    for (const doc of result.documents) {
      if (stopping) break
      tui?.progress({ label: 'Publishing', done: published + failed, total: result.documents.length })
      try {
        await publisher!.publishDocument(doc, args.dryRun ?? false)
        published++
      } catch (err: any) {
        if (stopping) break
        failed++
        console.error(`  [error] Failed to publish "${doc.title}": ${err.message ?? err}`)
      }
    }

    tui?.progress(null)
    const outcome = stopping ? 'Stopped.' : 'Done!'
    console.log(`\n${outcome} ${published} published${failed ? `, ${failed} failed` : ''}.`)
    if (stopping) console.log('Run the same command again to continue; published posts are updated, not duplicated.')
    if (args.dryRun) console.log('(dry run — no records were written)')
  }

  await stopTui()
}
