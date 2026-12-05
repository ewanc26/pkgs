import { afterEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { Tui } from '@ewanc26/tui'
import { setTui } from '@ewanc26/tui/session'
import { runWizard } from '../wizard.js'

const answering = (answers: unknown[]) => {
  const next = async () => answers.shift()
  setTui({ input: next, select: next, confirm: next } as unknown as Tui)
}

describe('bismuth wizard', () => {
  afterEach(() => setTui(null))

  it('builds a fetch command', async () => {
    answering(['fetch', ' did:plc:abc ', '3xyz', '', false])
    assert.deepEqual(await runWizard(), ['fetch', '--did', 'did:plc:abc', '--rkey', '3xyz', '--no-frontmatter'])
  })

  it('builds a conversion command that prints to the terminal', async () => {
    answering(['convert', 'package.json', true, ''])
    assert.deepEqual(await runWizard(), ['package.json', '--frontmatter'])
  })
})
