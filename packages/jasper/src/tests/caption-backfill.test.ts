import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { planCaptionFixes } from '../lib/caption-backfill.js'
import type { ParsedPost } from '../core/types.js'

const post = (iso: string, caption?: string, isStory = false): ParsedPost => ({
  id: iso, caption, createdAt: new Date(iso), media: [], isStory,
})
const record = (rkey: string, value: Record<string, unknown>) => ({
  uri: `at://did:plc:x/so.sprk.feed.post/${rkey}`, value,
})

describe('planCaptionFixes', () => {
  const a = '2025-06-04T13:12:03.000Z'
  const b = '2025-06-05T15:40:22.000Z'

  it('adds the export caption to a post published without one, keeping the record', () => {
    const fixes = planCaptionFixes(
      [record('3k1', { $type: 'so.sprk.feed.post', createdAt: a, media: { m: 1 } })],
      [post(a, 'Fresh #ramen')],
    )
    assert.equal(fixes.length, 1)
    assert.equal(fixes[0].rkey, '3k1')
    assert.deepEqual(fixes[0].value.media, { m: 1 })
    assert.equal((fixes[0].value.caption as { text: string }).text, 'Fresh #ramen')
  })

  it('leaves captioned, unmatched, caption-less and story posts alone', () => {
    const fixes = planCaptionFixes(
      [
        record('1', { createdAt: a, caption: { text: 'already' } }),
        record('2', { createdAt: b }),
        record('3', { createdAt: '2024-01-01T00:00:00.000Z' }),
      ],
      [post(a, 'new'), post(b, undefined), post('2024-01-01T00:00:00.000Z', 'story', true)],
    )
    assert.deepEqual(fixes, [])
  })
})
