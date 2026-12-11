import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { Tui } from '@ewanc26/tui'
import { allOptions, CliUsageError, renderHelp } from '@ewanc26/tui/cli'
import { setTui } from '@ewanc26/tui/session'
import { packFlags, spec } from '../cli.js'
import { rateLimitRetry } from '../rate-limit.js'
import { runWizard } from '../wizard.js'

describe('geode command line', () => {
  it('has no clashing flags and documents its own', () => {
    assert.doesNotThrow(() => allOptions(spec))
    const help = renderHelp(spec)
    for (const flag of ['--pack-name', '--prefix', '--overwrite', '--dry-run']) assert.match(help, new RegExp(flag))
  })

  it('names the pack after the ZIP unless told otherwise', () => {
    assert.deepEqual(packFlags({ input: 'dl/blob_cats.zip' }), { name: 'blob cats', description: undefined })
    assert.deepEqual(packFlags({ input: 'a.zip', 'pack-name': ' Blobs ', description: 'Round' }), {
      name: 'Blobs',
      description: 'Round',
    })
    assert.throws(() => packFlags({ input: 'a.zip', 'pack-name': 'x'.repeat(65) }), CliUsageError)
    assert.throws(() => packFlags({ input: 'a.zip', description: 'x'.repeat(301) }), CliUsageError)
  })
})

describe('rate-limited publishing', () => {
  it('waits out a 429 and sends the request again', async () => {
    let calls = 0
    const send = rateLimitRetry({ retryNow: () => true })
    const result = await send(async () => {
      if (++calls === 1) {
        throw Object.assign(new Error('Rate Limit Exceeded'), { status: 429, headers: new Headers({ 'retry-after': '1' }) })
      }
      return 'ok'
    })
    assert.equal(result, 'ok')
    assert.equal(calls, 2)
  })
})

describe('geode wizard', () => {
  const answering = (answers: unknown[]) => {
    const next = async () => answers.shift()
    setTui({ input: next, select: next, confirm: next } as unknown as Tui)
  }

  it('builds an import command, defaulting the pack name', async () => {
    answering(['.', 'publish', '', false])
    assert.deepEqual(await runWizard(), ['--input', '.', '--pack-name', 'Emoji'])
  })

  it('previews as a dry run with a chosen name', async () => {
    answering(['.', 'preview', 'Blobs', true])
    assert.deepEqual(await runWizard(), ['--input', '.', '--pack-name', 'Blobs', '--dry-run', '--overwrite'])
    setTui(null)
  })
})
