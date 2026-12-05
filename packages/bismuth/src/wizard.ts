/** The questions bismuth asks at a terminal when run without arguments. */
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { confirm, input, inputPath, select } from '@ewanc26/tui/prompt'
import { TASKS } from './offerings.js'

/** The command-line arguments equivalent to the answers given. */
export async function runWizard(): Promise<string[]> {
  const required = (what: string) => (answer: string) => (answer.trim() ? null : `Enter ${what}`)
  const task = await select('Bismuth: what would you like to do?', [...TASKS])

  if (task === 'fetch') {
    const did = await input('DID of the repository owner:', {
      validate: (answer) => (answer.trim().startsWith('did:') ? null : 'A DID starts with did:'),
    })
    const rkey = await input('Record key of the publication:', { validate: required('the rkey') })
    const folder = await inputPath(`Save into (Enter for ${join(homedir(), 'Downloads')}):`)
    const argv = ['fetch', '--did', did.trim(), '--rkey', rkey.trim()]
    if (folder) argv.push('--output', folder)
    if (!(await confirm('Include front matter?', true))) argv.push('--no-frontmatter')
    return argv
  }

  const file = await inputPath('JSON file to convert (you can drag it in):', {
    validate: (path) => (path && existsSync(path) && statSync(path).isFile() ? null : 'Enter an existing file'),
  })
  const argv = [file]
  if (await confirm('Include front matter?', true)) argv.push('--frontmatter')
  const output = await inputPath('Save as (Enter to print it here):')
  if (output) argv.push('--output', output)
  return argv
}
