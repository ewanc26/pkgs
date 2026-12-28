/**
 * rock-tumbl CLI: convert a Tumblr export to site.standard.document records,
 * and optionally publish them. Flags, help, prompts, sign-in and progress are
 * the same as every croft.click CLI (`@ewanc26/tui`); only the options differ.
 */

import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { runAccountCommand, signIn } from '@ewanc26/tui/accounts'
import { CliUsageError, packageVersion, parseCli, runCli, standardOptions, type CliSpec, type CliValues } from '@ewanc26/tui/cli'
import { log } from '@ewanc26/tui/log'
import { interruptHandler, reportProgress, trackCancellation } from '@ewanc26/tui/progress'
import { reportCancelled, reportFailure, reportOutcome, reportResume } from '@ewanc26/tui/status'
import { confirm, isNonInteractive } from '@ewanc26/tui/prompt'
import { startTui } from '@ewanc26/tui/session'
import { detectLayout, parseArchive } from './archive.js'
import { oauth } from './auth.js'
import { convertArchive, validateSite } from './convert.js'
import { pickCoverImages, pickMediaBlobs, rewriteMediaReferences, uploadArchiveMedia } from './media.js'
import { normalizePublicationUrl, publicationWellKnownBody, publicationWellKnownPath } from './publication.js'
import { StandardSitePublisher } from './publisher.js'
import { restartArgv, selfCommand } from './restart.js'
import { runWizard } from './wizard.js'

const PUBLICATION = 'Publication'

export const spec: CliSpec = {
  name: 'rock-tumbl',
  tui: 'Rock Tumbl',
  summary: 'Convert Tumblr exports to Standard.site documents',
  usage: ['-i <archive.zip|export-dir> -s <publication-url|at-uri> [options]'],
  options: [
    standardOptions.input('Tumblr export, a ZIP or extracted folder'),
    {
      name: 'site', short: 's', type: 'string', value: 'url|at-uri',
      description: 'Publication URL, or an existing publication AT URI, used as each document’s site',
    },
    standardOptions.output('Also write the converted documents as JSON'),
    { name: 'publish', type: 'boolean', description: 'Publish the documents to Standard.site' },
    standardOptions.dryRun('Show what would be published without writing records'),
    standardOptions.yes('Publish without asking first'),
    { name: 'include-private', type: 'boolean', description: 'Include private and draft posts (left out by default)' },
    { name: 'upload-media', type: 'boolean', description: 'Upload the media posts use and rewrite their links (with --publish). The media stays on the PDS through a sidecar record (see the README)' },
    { name: 'max-media-bytes', type: 'string', value: 'n', description: 'Skip media files larger than this (default 5242880, 5 MiB)' },
    { name: 'create-publication', type: 'boolean', group: PUBLICATION, description: 'Create a site.standard.publication record for --site (with --publish)' },
    { name: 'publication-name', type: 'string', value: 'name', group: PUBLICATION, description: 'Its name (needed with --create-publication)' },
    { name: 'publication-description', type: 'string', value: 'text', group: PUBLICATION, description: 'Its description' },
    { name: 'well-known-out', type: 'string', value: 'path', group: PUBLICATION, description: 'Write the .well-known verification body to this file' },
    {
      name: 'service', type: 'string', hidden: true, description: '',
      removed: 'Choosing a PDS is no longer needed: rock-tumbl publishes to the PDS of the account you sign in with.',
    },
  ],
  signIn: true,
  examples: [
    { note: 'Preview a conversion', command: 'rock-tumbl -i export.zip -s https://blog.example -o preview.json' },
    { note: 'Sign in once (opens your browser)', command: 'rock-tumbl --login --handle you.bsky.social' },
    {
      note: 'Create a publication and import everything',
      command: 'rock-tumbl -i export.zip -s https://blog.example --publish --create-publication --publication-name "My blog" --upload-media',
    },
  ],
  notes: ['Run rock-tumbl with no arguments in a terminal to be asked for everything.'],
}

const str = (values: CliValues, name: string) => (typeof values[name] === 'string' ? (values[name] as string) : undefined)
const bool = (values: CliValues, name: string) => values[name] === true
const logAt = (level: string, message: string) =>
  level === 'error' ? log.error(message) : level === 'warn' ? log.warn(message) : log.info(message)

async function main({ values: given }: { values: CliValues }): Promise<void> {
  if (await runAccountCommand(oauth, spec.name, given)) return

  await startTui({ onInterrupt: interruptHandler })
  let values = given
  // Nothing to go on and a person at the terminal: ask.
  if (!str(values, 'input') && !str(values, 'site') && !isNonInteractive()) {
    values = { ...given, ...parseCli(spec, await runWizard()).values }
  }

  const input = str(values, 'input')
  const site = str(values, 'site')
  if (!input || !site) throw new CliUsageError('--input and --site are required.')
  validateSite(site)

  const publish = bool(values, 'publish')
  const dryRun = bool(values, 'dry-run')
  if (bool(values, 'create-publication')) {
    if (!publish) throw new CliUsageError('--create-publication needs --publish.')
    if (!str(values, 'publication-name')) throw new CliUsageError('--publication-name is needed with --create-publication.')
    if (site.startsWith('at://')) throw new CliUsageError('--site must be the publication URL when creating one.')
  }
  if (bool(values, 'upload-media') && !publish) throw new CliUsageError('--upload-media needs --publish.')

  let maxMediaBytes: number | undefined
  const maxBytes = str(values, 'max-media-bytes')
  if (maxBytes !== undefined) {
    maxMediaBytes = Number(maxBytes)
    if (!Number.isInteger(maxMediaBytes) || maxMediaBytes <= 0) {
      throw new CliUsageError('--max-media-bytes must be a positive whole number.')
    }
  }

  log.section('Reading Tumblr export')
  const detection = await detectLayout(input)
  log.keyValue('Input', input)
  log.keyValue('Layout', detection.layout)
  log.keyValue('Entries', detection.entryCount)
  const archive = await parseArchive(input, { includePrivate: bool(values, 'include-private') })
  log.keyValue('Posts', archive.posts.length)
  for (const warning of archive.warnings.slice(0, 5)) log.warn(warning)
  if (archive.posts.length === 0) return log.info('No posts to import.')

  let documentSite = site
  let coverImages: ReturnType<typeof pickCoverImages> | undefined
  let mediaBlobs: ReturnType<typeof pickMediaBlobs> | undefined
  let publisher: StandardSitePublisher | undefined
  const cancellation = trackCancellation()
  try {
    if (publish) {
      const account = await signIn(oauth, spec.name, str(values, 'handle'))
      if (!dryRun && !bool(values, 'yes') && !isNonInteractive()) {
        const question = `Publish ${archive.posts.length} post(s) as ${account.handle ?? account.did}?`
        if (!(await confirm(question, false, '--yes'))) return log.info('Nothing was published.')
      }
      // If the terminal restarts mid-publish, this brings the same publish back.
      if (!dryRun) {
        reportResume(restartArgv(process.argv.slice(2), selfCommand(process.argv[1], process.execPath)))
      }
      const waits = reportProgress('Publishing', cancellation.isCancelled)
      publisher = new StandardSitePublisher({
        session: account.session,
        isCancelled: cancellation.isCancelled,
        retryNow: waits.retryNow,
        onWait: (wait) => waits.onWait(wait),
        onLog: logAt,
      })
      await publisher.connect()

      if (bool(values, 'create-publication')) {
        const publication = await publisher.createPublication(
          {
            url: normalizePublicationUrl(site),
            name: str(values, 'publication-name')!,
            description: str(values, 'publication-description'),
          },
          dryRun,
        )
        documentSite = publication.uri
        const wellKnownBody = publicationWellKnownBody(publication.uri)
        log.section('Publication')
        log.keyValue('Record', publication.uri)
        log.info(`Verify ${normalizePublicationUrl(site)} by serving ${publicationWellKnownPath(site)}:`)
        log.raw(wellKnownBody.trimEnd())
        const wellKnownOut = str(values, 'well-known-out')
        if (wellKnownOut) {
          await mkdir(dirname(wellKnownOut), { recursive: true })
          await writeFile(wellKnownOut, wellKnownBody, 'utf-8')
          log.success(`Wrote the verification body to ${wellKnownOut}`)
        }
      }

      if (bool(values, 'upload-media')) {
        log.section('Media')
        if (dryRun) {
          log.info('Dry run: media is not uploaded, so document links stay relative.')
        } else {
          const progress = reportProgress('Media', cancellation.isCancelled)
          const media = await uploadArchiveMedia(publisher, input, archive.posts, {
            maxBytes: maxMediaBytes,
            onLog: logAt,
            onProgress: (done, total) => progress.update(done, total),
          })
          progress.finish()
          log.keyValue('Uploaded', `${media.uploaded} (${media.bytes} bytes)`)
          if (media.skipped) log.keyValue('Skipped (too large)', media.skipped)
          if (media.failed) log.keyValue('Failed', media.failed)
          for (const post of archive.posts) {
            if (post.body) post.body = rewriteMediaReferences(post.body, media.urlByPath)
          }
          coverImages = pickCoverImages(archive.posts, media.blobByPath)
          mediaBlobs = pickMediaBlobs(archive.posts, media.blobByPath)
        }
      }
    }

    log.section('Converting')
    const result = convertArchive(archive.posts, { site: documentSite, includePrivate: bool(values, 'include-private'), coverImages, mediaBlobs })
    log.keyValue('Converted', result.documents.length)
    log.keyValue('Skipped', result.skipped)
    for (const error of result.errors.slice(0, 5)) log.warn(error.message)
    for (const warning of result.warnings.slice(0, 5)) log.warn(warning)
    const output = str(values, 'output')
    if (output) {
      // mediaBlobs is written to a sidecar record, not the document, so keep it out of the export.
      const documents = result.documents.map(({ mediaBlobs: _mediaBlobs, ...document }) => document)
      await writeFile(output, JSON.stringify(documents, null, 2), 'utf-8')
      log.success(`Wrote ${output}`)
    }

    if (!publisher) return
    if (result.documents.length === 0) return log.info('No documents to publish.')

    log.section(dryRun ? 'Preview' : 'Publishing')
    const progress = reportProgress('Publishing', cancellation.isCancelled)
    let published = 0
    let failed = 0
    for (const doc of result.documents) {
      if (cancellation.isCancelled()) break
      progress.update(published + failed, result.documents.length)
      try {
        await publisher.publishDocument(doc, dryRun)
        published++
      } catch (error) {
        if (cancellation.isCancelled()) break
        failed++
        log.error(`Could not publish "${doc.title}": ${(error as Error).message}`)
      }
    }
    progress.finish()
    if (dryRun) log.success(`Preview only: ${published} document(s) would be published.`)
    else log.success(`Published ${published} document(s).`)
    if (failed) log.warn(`${failed} document(s) failed.`)
    if (cancellation.isCancelled()) reportCancelled(`Stopped after ${published} document(s)`)
    else if (failed) reportFailure(`${failed} document(s) failed`)
    else reportOutcome(dryRun ? `Preview: ${published} document(s)` : `Published ${published} document(s)`)
    if (!dryRun && published > 0 && !cancellation.isCancelled()) {
      await publisher.logToolkitUse(published).catch((error: Error) =>
        log.warn(`Failed to log toolkit usage: ${error.message}`),
      )
    }
    if (cancellation.isCancelled()) {
      log.warn('Stopped before every document was published. Run the same command again to continue; published documents are updated, not duplicated.')
    }
  } finally {
    cancellation.dispose()
  }
}

export function runCLI(argv: string[] = process.argv.slice(2)): Promise<void> {
  return runCli({ ...spec, version: packageVersion(import.meta.url) }, main, argv)
}
