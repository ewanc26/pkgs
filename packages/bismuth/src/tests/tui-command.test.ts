import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const bin = fileURLToPath(new URL('../bin.js', import.meta.url))
const bismuth = (...args: string[]) => spawnSync(process.execPath, [bin, ...args], { input: '', encoding: 'utf8', timeout: 20_000 })

describe('bismuth tui', () => {
  it('refuses files and options, which it asks for, rather than half using them', () => {
    for (const args of [['-o', 'post.md'], ['-f'], ['doc.json']]) {
      const { status, stderr } = bismuth('tui', ...args)
      assert.equal(status, 2, args.join(' '))
      assert.match(stderr, /bismuth tui takes no file or options/, args.join(' '))
    }
  })

  it('still shows help', () => {
    const { status, stdout } = bismuth('tui', '--help')
    assert.equal(status, 0)
    assert.match(stdout, /bismuth/)
  })
})
