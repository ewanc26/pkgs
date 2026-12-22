import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import {
  blueskyDroppedMedia,
  blueskyPartCount,
  buildBlueskyPostRecord,
  buildBlueskyText,
  chunkForBluesky,
  isBlueskyPostComplete,
  orderBlueskyThread,
  publishBlueskyPost,
  type BlueskyRecordRef,
} from '../lib/bluesky-publisher.js'

const upload = (cid: string, aspectRatio?: { width: number; height: number }) => ({
  blob: { cid, mimeType: 'image/jpeg', size: 1234 },
  alt: 'alt',
  aspectRatio,
})

describe('buildBlueskyPostRecord', () => {
  const createdAt = '2025-06-04T13:12:03.000Z'

  it('writes an app.bsky.feed.post with an images embed', () => {
    const record = buildBlueskyPostRecord({
      createdAt,
      caption: 'Hello',
      images: [upload('bafy1', { width: 4, height: 3 })],
    }) as any

    assert.equal(record.$type, 'app.bsky.feed.post')
    assert.equal(record.text, 'Hello')
    assert.equal(record.createdAt, createdAt)
    assert.equal(record.embed.$type, 'app.bsky.embed.images')
    assert.deepEqual(record.embed.images[0], {
      image: { $type: 'blob', ref: { $link: 'bafy1' }, mimeType: 'image/jpeg', size: 1234 },
      alt: 'alt',
      aspectRatio: { width: 4, height: 3 },
    })
    assert.equal(record.facets, undefined)
  })

  it('writes the images it is given, in order', () => {
    const images = [1, 2, 3, 4].map((n) => upload(`bafy${n}`))
    const record = buildBlueskyPostRecord({ createdAt, images }) as any
    assert.equal(record.embed.images.length, 4)
    assert.equal(record.embed.images[3].image.ref.$link, 'bafy4')
    assert.equal(record.reply, undefined)
  })

  it('adds a reply reference to a thread part', () => {
    const root = { uri: 'at://did:plc:x/app.bsky.feed.post/1', cid: 'cid1' }
    const parent = { uri: 'at://did:plc:x/app.bsky.feed.post/2', cid: 'cid2' }
    const record = buildBlueskyPostRecord({ createdAt, images: [upload('bafy5')], reply: { root, parent } }) as any
    assert.deepEqual(record.reply, { root, parent })
  })

  it('publishes an image-only post with empty text', () => {
    const record = buildBlueskyPostRecord({ createdAt, images: [upload('bafy1')] }) as any
    assert.equal(record.text, '')
    assert.equal(record.embed.images[0].aspectRatio, undefined)
  })
})

describe('buildBlueskyText', () => {
  it('returns empty text for a missing or blank caption', () => {
    assert.deepEqual(buildBlueskyText(undefined), { text: '' })
    assert.deepEqual(buildBlueskyText('   '), { text: '' })
  })

  it('uses Bluesky richtext facet types with UTF-8 byte offsets', () => {
    const { text, facets } = buildBlueskyText('café #tag https://example.com')
    assert.equal(text, 'café #tag https://example.com')
    assert.deepEqual(facets, [
      {
        index: { byteStart: 6, byteEnd: 10 },
        features: [{ $type: 'app.bsky.richtext.facet#tag', tag: 'tag' }],
      },
      {
        index: { byteStart: 11, byteEnd: 30 },
        features: [{ $type: 'app.bsky.richtext.facet#link', uri: 'https://example.com' }],
      },
    ])
  })

  it('truncates to 300 graphemes, ending with an ellipsis', () => {
    const { text } = buildBlueskyText('a'.repeat(400))
    assert.equal([...text].length, 300)
    assert.ok(text.endsWith('…'))
  })
})

describe('chunkForBluesky', () => {
  it('splits images into parts of at most four, keeping order', () => {
    const images = [1, 2, 3, 4, 5, 6, 7, 8, 9]
    assert.deepEqual(chunkForBluesky(images), [[1, 2, 3, 4], [5, 6, 7, 8], [9]])
  })

  it('keeps a four-image post as a single part', () => {
    assert.deepEqual(chunkForBluesky([1, 2, 3, 4]), [[1, 2, 3, 4]])
  })
})

describe('blueskyDroppedMedia', () => {
  it('reports nothing when there is no video, whatever the image count', () => {
    assert.deepEqual(blueskyDroppedMedia([{ type: 'image' }, { type: 'image' }]), [])
    assert.deepEqual(blueskyDroppedMedia(Array.from({ length: 6 }, () => ({ type: 'image' }))), [])
  })

  it('reports videos', () => {
    assert.deepEqual(blueskyDroppedMedia([{ type: 'image' }, { type: 'video' }]), [
      '1 video not imported (Bluesky does not support videos)',
    ])
  })
})

const at = (n: number) => `at://did:plc:x/app.bsky.feed.post/${n}`
const ref = (n: number, reply?: BlueskyRecordRef['reply']): BlueskyRecordRef => ({ uri: at(n), cid: `cid${n}`, reply })

describe('orderBlueskyThread', () => {
  it('orders the root and each reply after its parent, whatever the list order', () => {
    const root = ref(1)
    const second = ref(2, { root: root, parent: root })
    const third = ref(3, { root: root, parent: second })
    assert.deepEqual(orderBlueskyThread([third, root, second]).map((r) => r.uri), [at(1), at(2), at(3)])
  })

  it('returns nothing when there is no root', () => {
    assert.deepEqual(orderBlueskyThread([ref(2, { root: ref(1), parent: ref(1) })]), [])
  })
})

describe('thread completeness', () => {
  const media = (n: number) => Array.from({ length: n }, () => ({ type: 'image' }))

  it('needs one part per four photos', () => {
    assert.equal(blueskyPartCount(media(1)), 1)
    assert.equal(blueskyPartCount(media(4)), 1)
    assert.equal(blueskyPartCount(media(5)), 2)
    assert.equal(blueskyPartCount([{ type: 'video' }]), 1)
  })

  it('treats a thread as done only when it holds every part', () => {
    const root = ref(1)
    const partial = [root]
    assert.equal(isBlueskyPostComplete(partial, media(9)), false)
    assert.equal(isBlueskyPostComplete([root, ref(2, { root, parent: root }), ref(3, { root, parent: ref(2) })], media(9)), true)
    assert.equal(isBlueskyPostComplete(undefined, media(1)), false)
  })
})

describe('publishBlueskyPost resume', () => {
  // A 64x64 PNG, enough for the Node image helpers to process.
  const png = (() => {
    const w = 64, h = 64
    const rows = Array.from({ length: h }, (_, y) => Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, (_, x) => [x * 4 % 256, y * 4 % 256, 128]).flat())]))
    const chunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
      const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32 ? zlib.crc32(Buffer.concat([Buffer.from(type), data])) : 0)
      return Buffer.concat([len, Buffer.from(type), data, crc])
    }
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
    return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]))
  })()

  it('writes only the missing parts, replying to the existing root and last part', async () => {
    const created: any[] = []
    const client: any = {
      assertDid: 'did:plc:x',
      async uploadBlob(data: Uint8Array, o: { encoding: string }) {
        return { body: { blob: { ref: { toString: () => 'bafk' + data.length }, mimeType: o.encoding, size: data.length } } }
      },
      async call(_m: unknown, input: any) {
        created.push(input)
        return { uri: at(100 + created.length), cid: `new${created.length}` }
      },
    }
    const root = ref(1)
    const existing = [root, ref(2, { root, parent: root })]
    const images = Array.from({ length: 9 }, () => ({ data: png }))
    const result = await publishBlueskyPost(client, images, '2024-07-01T09:00:00.000Z', 'Nine', false, existing)

    assert.equal(result.success, true)
    assert.equal(created.length, 1, 'only part 3 is written')
    assert.equal(created[0].record.embed.images.length, 1)
    assert.deepEqual(created[0].record.reply, {
      root: { uri: at(1), cid: 'cid1' },
      parent: { uri: at(2), cid: 'cid2' },
    })
    assert.equal(created[0].record.text, '', 'caption stays on the first part')
  })
})
