/** The questions rock-tumbl asks at a terminal when run without arguments. */
import { existsSync } from 'node:fs'
import { chooseOutcome, confirm, input, inputPath } from '@ewanc26/tui/prompt'

/** The command-line arguments equivalent to the answers given. */
export async function runWizard(): Promise<string[]> {
  const archive = await inputPath('Tumblr export, a ZIP or extracted folder (you can drag it in):', {
    validate: (path) => (!path ? 'Enter the path to your export' : existsSync(path) ? null : `Nothing found at ${path}`),
  })
  const action = await chooseOutcome('Standard.site')
  const site = (
    await input('Publication URL, or an existing publication AT URI:', {
      validate: (answer) => (/^(https?|at):\/\/\S+$/.test(answer.trim()) ? null : 'Start with https:// or at://'),
    })
  ).trim()

  const argv = ['--input', archive, '--site', site]
  if (await confirm('Include private and draft posts?', false)) argv.push('--include-private')

  if (action === 'file') {
    const output = await inputPath('Save the converted documents to:', {
      validate: (answer) => (answer ? null : 'Enter a file name'),
    })
    return [...argv, '--output', output]
  }

  argv.push('--publish')
  if (action === 'preview') argv.push('--dry-run')
  if (!site.startsWith('at://') && (await confirm('Create a new publication for this URL?', false))) {
    const name = await input('Publication name:', { validate: (answer) => (answer.trim() ? null : 'Enter a name') })
    argv.push('--create-publication', '--publication-name', name.trim())
  }
  if (await confirm('Upload the images and media your posts use?', true)) argv.push('--upload-media')
  return argv
}
