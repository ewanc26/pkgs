import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { restartArgv, selfCommand } from '../restart.js'

describe('rock-tumbl restart command', () => {
  it('reruns the same flags with --yes, once', () => {
    const argv = ['--input', 'export.zip', '--site', 'https://blog.example', '--publish', '--yes']
    assert.deepEqual(
      restartArgv(argv, ['/usr/local/bin/rock-tumbl']),
      ['/usr/local/bin/rock-tumbl', '--input', 'export.zip', '--site', 'https://blog.example', '--publish', '--yes'],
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
