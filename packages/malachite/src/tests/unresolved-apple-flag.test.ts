import { describe, it } from 'node:test';
import assert from 'node:assert';
import { unresolvedAppleAction } from '../lib/cli.js';

describe('--unresolved-apple', () => {
  it('stops by default', () => {
    assert.strictEqual(unresolvedAppleAction(undefined, undefined), 'stop');
  });

  it('accepts stop, skip and allow, in any case', () => {
    assert.strictEqual(unresolvedAppleAction('skip', undefined), 'skip');
    assert.strictEqual(unresolvedAppleAction('ALLOW', undefined), 'allow');
    assert.strictEqual(unresolvedAppleAction(' stop ', undefined), 'stop');
  });

  it('treats --allow-unresolved-apple as an alias for allow', () => {
    assert.strictEqual(unresolvedAppleAction(undefined, true), 'allow');
    assert.strictEqual(unresolvedAppleAction('allow', true), 'allow');
  });

  it('rejects unknown actions and a conflicting alias', () => {
    assert.throws(() => unresolvedAppleAction('drop', undefined), /Use one of: stop, skip, allow/);
    assert.throws(() => unresolvedAppleAction('skip', true), /conflicts/);
  });
});
