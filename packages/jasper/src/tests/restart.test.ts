import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { restartArgv, selfCommand } from '../lib/restart.js'

describe('jasper restart command', () => {
  it('carries on the saved import, with --yes and --resume once each', () => {
    const argv = ['--input', 'export.zip', '--resume', '--target', 'spark', '--yes']
    assert.deepEqual(
      restartArgv(argv, ['/usr/local/bin/jasper']),
      ['/usr/local/bin/jasper', '--input', 'export.zip', '--target', 'spark', '--resume', '--yes'],
    )
  })

  it('brings back only what is left of a limit', () => {
    for (const argv of [['-i', 'e.zip', '--limit', '50'], ['-i', 'e.zip', '--limit=50']]) {
      assert.deepEqual(restartArgv(argv, ['jasper'], 20), ['jasper', '-i', 'e.zip', '--limit', '20', '--resume', '--yes'])
    }
  })

  it('runs the script directly when it can be executed', () => {
    assert.deepEqual(
      selfCommand('dist/bin.js', '/usr/bin/node', 'linux', () => true),
      [`${process.cwd()}/dist/bin.js`],
    )
  })

  it('runs through node when the script cannot be executed', () => {
    assert.deepEqual(
      selfCommand('dist/bin.js', '/usr/bin/node', 'linux', () => false),
      ['/usr/bin/node', `${process.cwd()}/dist/bin.js`],
    )
  })

  it('always runs through node on Windows', () => {
    assert.deepEqual(
      selfCommand('dist/bin.js', 'C:\\node.exe', 'win32', () => true),
      ['C:\\node.exe', `${process.cwd()}/dist/bin.js`],
    )
  })

  it('has no command without a script path', () => {
    assert.deepEqual(selfCommand(undefined, '/usr/bin/node'), [])
  })
})
