/**
 * geode CLI: import a ZIP of images as a Colibri Social emoji pack. Flags,
 * help, prompts, sign-in and progress are the same as every croft.click CLI
 * (`@ewanc26/tui`); only the options differ.
 */

import { openAsBlob } from 'node:fs'
import { stat } from 'node:fs/promises'
import { runAccountCommand, signIn } from '@ewanc26/tui/accounts'
import { CliUsageError, packageVersion, parseCli, runCli, standardOptions, type CliSpec, type CliValues } from '@ewanc26/tui/cli'
import { log } from '@ewanc26/tui/log'
import { interruptHandler, reportProgress, trackCancellation } from '@ewanc26/tui/progress'
import { confirm, isNonInteractive } from '@ewanc26/tui/prompt'
import { startTui } from '@ewanc26/tui/session'
import { isImagePath, readEmojiArchive, readEmojiImage } from './archive.js'
import { oauth } from './auth.js'
import { checkPackName, packNameFor } from './emoji.js'
import { planImport, summarisePlan } from './plan.js'
import { EmojiPublisher } from './publisher.js'
import { runWizard } from './wizard.js'

const MAX_DESCRIPTION_LENGTH = 300

export const spec: CliSpec = {
  name: 'geode',
  tui: 'Geode',
  summary: 'Import a ZIP of images, or a single image, as a Colibri Social emoji pack',
  usage: ['-i <emoji.zip or image> [options]'],
  options: [
    standardOptions.input('A ZIP of PNG, WebP or GIF images (one emoji each), or one image to import as a single emoji'),
    { name: 'pack-name', short: 'n', type: 'string', value: 'name', description: 'Pack name (default: the ZIP’s file name)' },
    { name: 'description', type: 'string', value: 'text', description: 'Pack description' },
    { name: 'prefix', type: 'string', value: 'text', description: 'Put this in front of every emoji name, e.g. blob_' },
    { name: 'overwrite', type: 'boolean', description: 'Replace emoji you already have under the same name with a different image' },
    standardOptions.dryRun('Show what would be imported without writing anything'),
    standardOptions.yes('Import without asking first'),
  ],
  signIn: true,
  examples: [
    { note: 'Preview an import (signs in to compare with your emoji; writes nothing)', command: 'geode -i blobcats.zip --dry-run' },
    { note: 'Sign in once (opens your browser)', command: 'geode --login --handle you.bsky.social' },
    { note: 'Import as a named pack', command: 'geode -i blobcats.zip --pack-name "Blob cats" --prefix blob_' },
    { note: 'Import one image as a single emoji, in a pack named after it', command: 'geode -i party-parrot.gif' },
  ],
  notes: [
    'Each image must be a PNG, WebP or GIF of up to 128 KB; others are skipped. Names become lowercase letters, digits and underscores, so “Party Parrot.gif” is :party_parrot:.',
    'Running the same import again is safe: emoji and pack entries already there are kept, not duplicated.',
    'Run geode with no arguments in a terminal to be asked for everything.',
  ],
}

const str = (values: CliValues, name: string) => (typeof values[name] === 'string' ? (values[name] as string) : undefined)
const bool = (values: CliValues, name: string) => values[name] === true
const logAt = (level: string, message: string) =>
  level === 'error' ? log.error(message) : level === 'warn' ? log.warn(message) : log.info(message)

/** The pack name and description from the flags, checked. */
export function packFlags(values: CliValues): { name: string; description?: string } {
  const input = str(values, 'input') ?? ''
  let name: string
  try {
    name = checkPackName(str(values, 'pack-name') ?? packNameFor(input))
  } catch (error) {
    throw new CliUsageError(`--pack-name: ${(error as Error).message}`)
  }
  const description = str(values, 'description')?.trim() || undefined
  if (description && [...new Intl.Segmenter().segment(description)].length > MAX_DESCRIPTION_LENGTH) {
    throw new CliUsageError(`--description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.`)
  }
  return { name, description }
}

async function main({ values: given }: { values: CliValues }): Promise<void> {
  if (await runAccountCommand(oauth, spec.name, given)) return

  await startTui({ onInterrupt: interruptHandler })
  let values = given
  // Nothing to go on and a person at the terminal: ask.
  if (!str(values, 'input') && !isNonInteractive()) {
    values = { ...given, ...parseCli(spec, await runWizard()).values }
  }

  const input = str(values, 'input')
  if (!input) throw new CliUsageError('--input is required.')
  const info = await stat(input).catch(() => null)
  if (!info?.isFile()) throw new CliUsageError(`No file at ${input}.`)
  const pack = packFlags(values)
  const dryRun = bool(values, 'dry-run')

  log.section(isImagePath(input) ? 'Reading image' : 'Reading ZIP')
  const file = await openAsBlob(input)
  const options = { prefix: str(values, 'prefix') }
  const archive = isImagePath(input) ? await readEmojiImage(file, input, options) : await readEmojiArchive(file, options)
  log.keyValue('Emoji', archive.emojis.length)
  log.keyValue('Skipped', archive.skipped.length)
  for (const file of archive.skipped.slice(0, 10)) log.warn(`Skipped ${file.path}: ${file.reason}`)
  if (archive.skipped.length > 10) log.warn(`…and ${archive.skipped.length - 10} more skipped.`)
  for (const entry of archive.renamed) log.info(`${entry.path} is :${entry.to}:, as :${entry.from}: was taken`)
  if (archive.emojis.length === 0) return log.info('No emoji to import.')

  const cancellation = trackCancellation()
  try {
    const account = await signIn(oauth, spec.name, str(values, 'handle'))
    const waits = reportProgress('Importing', cancellation.isCancelled)
    const publisher = new EmojiPublisher({
      session: account.session,
      isCancelled: cancellation.isCancelled,
      retryNow: waits.retryNow,
      onWait: (wait) => waits.onWait(wait),
      onLog: logAt,
    })

    log.section('Checking your emoji')
    const existing = await publisher.readExisting()
    const plan = planImport(archive.emojis, existing, publisher.getDid(), {
      packName: pack.name,
      description: pack.description,
      overwrite: bool(values, 'overwrite'),
    })
    const summary = summarisePlan(plan)
    log.keyValue('Pack', `${pack.name}${plan.pack.existingUri ? ' (already there; adding to it)' : ' (new)'}`)
    log.keyValue('New emoji', summary.create)
    if (summary.keep) log.keyValue('Already imported', summary.keep)
    if (summary.replace) log.keyValue('Replacing', summary.replace)
    if (summary.conflict) {
      log.keyValue('Name taken by another image', summary.conflict)
      log.info('Those are left alone. Pass --overwrite to replace them, or --prefix to import them under other names.')
    }
    if (summary.create + summary.replace + summary.addToPack === 0) {
      if (summary.conflict) return log.warn('Nothing imported: the remaining names are taken by other images (see above).')
      return log.success('Nothing to do: this pack is already imported.')
    }

    if (!dryRun && !bool(values, 'yes') && !isNonInteractive()) {
      const question =
        `Write ${summary.create + summary.replace} emoji and add ${summary.addToPack} to "${pack.name}"` +
        ` as ${account.handle ?? account.did}?`
      if (!(await confirm(question, false, '--yes'))) return log.info('Nothing was imported.')
    }

    log.section(dryRun ? 'Preview' : 'Importing')
    const progress = reportProgress('Importing', cancellation.isCancelled)
    const result = await publisher.run(plan, {
      dryRun,
      onProgress: ({ done, total }) => progress.update(done, total),
    })
    progress.finish()

    const written = result.created + result.replaced
    if (dryRun) log.success(`Preview only: ${written} emoji would be written and ${result.added} added to "${pack.name}".`)
    else log.success(`Wrote ${written} emoji and added ${result.added} to "${pack.name}".`)
    if (result.packUri && !dryRun) log.keyValue('Pack', result.packUri)
    if (!dryRun && written > 0 && !result.cancelled) {
      await publisher.logToolkitUse(written).catch((err: Error) => log.warn(`Failed to log toolkit usage: ${err.message}`))
    }
    if (result.failed.length) log.warn(`${result.failed.length} emoji failed. Run the same command again to retry them.`)
    if (result.cancelled) {
      log.warn('Stopped before every emoji was imported. Run the same command again to continue; nothing is duplicated.')
    }
  } finally {
    cancellation.dispose()
  }
}

export function runCLI(argv: string[] = process.argv.slice(2)): Promise<void> {
  return runCli({ ...spec, version: packageVersion(import.meta.url) }, main, argv)
}
