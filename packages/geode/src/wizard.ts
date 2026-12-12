/** The questions geode asks at a terminal when run without arguments. */
import { existsSync } from 'node:fs'
import { chooseOutcome, confirm, input, inputPath } from '@ewanc26/tui/prompt'
import { MAX_PACK_NAME_LENGTH, packNameFor } from './emoji.js'

/** The command-line arguments equivalent to the answers given. */
export async function runWizard(): Promise<string[]> {
  const zip = await inputPath('ZIP of emoji images, or a single image (you can drag it in):', {
    validate: (path) => (!path ? 'Enter the path to your ZIP' : existsSync(path) ? null : `Nothing found at ${path}`),
  })
  const action = await chooseOutcome('Colibri', { file: false })
  const suggested = packNameFor(zip)
  const name =
    (
      await input(`Pack name (leave empty for "${suggested}"):`, {
        validate: (answer) =>
          answer.trim().length > MAX_PACK_NAME_LENGTH ? `Keep it to ${MAX_PACK_NAME_LENGTH} characters` : null,
      })
    ).trim() || suggested

  const argv = ['--input', zip, '--pack-name', name]
  if (action === 'preview') argv.push('--dry-run')
  if (await confirm('Replace emoji you already have under the same name?', false)) argv.push('--overwrite')
  return argv
}
