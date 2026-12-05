import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { Tui } from '@ewanc26/tui'
import { setTui } from '@ewanc26/tui/session'
import { rateLimitRetry } from '../rate-limit.js'
import { runWizard } from '../wizard.js'

describe('rate-limited publishing', () => {
  it('waits out a 429 and sends the request again', async () => {
    let calls = 0
    const waits: number[] = []
    const send = rateLimitRetry({ retryNow: () => true, onWait: (w) => waits.push(w.totalWaitSeconds) })
    const result = await send(async () => {
      if (++calls === 1) {
        throw Object.assign(new Error('Rate Limit Exceeded'), {
          status: 429,
          headers: new Headers({ 'retry-after': '3600' }),
        })
      }
      return 'ok'
    })
    assert.equal(result, 'ok')
    assert.equal(calls, 2)
    assert.ok(waits[0]! >= 3600)
  })

  it('passes other failures straight through', async () => {
    await assert.rejects(rateLimitRetry()(async () => { throw new Error('bad record') }), /bad record/)
  })
})

describe('rock-tumbl wizard', () => {
  const answering = (answers: unknown[]) => {
    const next = async () => answers.shift()
    setTui({ input: next, select: next, confirm: next } as unknown as Tui)
  }

  it('builds a conversion command', async () => {
    answering(['.', 'file', 'https://b.example', false, 'out.json'])
    const argv = await runWizard()
    assert.deepEqual(argv, ['--input', '.', '--site', 'https://b.example', '--output', 'out.json'])
  })

  it('builds a publish command with a new publication', async () => {
    answering(['.', 'publish', 'https://b.example', false, true, 'My blog', true])
    const argv = await runWizard()
    assert.deepEqual(argv.slice(4), [
      '--publish', '--create-publication', '--publication-name', 'My blog', '--upload-media',
    ])
  })

  it('previews as a dry run', async () => {
    answering(['.', 'preview', 'at://did:plc:x/site.standard.publication/1', false, false])
    const argv = await runWizard()
    assert.deepEqual(argv.slice(4), ['--publish', '--dry-run'])
    setTui(null)
  })
})
