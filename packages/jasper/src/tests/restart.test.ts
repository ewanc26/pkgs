import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { restartArgv, selfCommand } from '../lib/restart.js'

describe('jasper restart command', () => {
  it('reruns the same flags with --yes, once', () => {
    const argv = ['--input', 'export.zip', '--target', 'bluesky', '--yes']
    assert.deepEqual(
      restartArgv(argv, ['/usr/local/bin/jasper']),
      ['/usr/local/bin/jasper', '--input', 'export.zip', '--target', 'bluesky', '--yes'],
    )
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
