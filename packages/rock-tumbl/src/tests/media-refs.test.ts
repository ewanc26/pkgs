import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { pickMediaBlobs, type UploadedBlob } from '../media.js'
import { convertArchive } from '../convert.js'
import type { AtProtoBlobRef, StandardDocumentValue, TumblrMedia, TumblrPost } from '../types.js'
import { MEDIA_REFS_COLLECTION, StandardSitePublisher } from '../publisher.js'

const SITE = 'https://blog.example'

const blob = (cid: string): AtProtoBlobRef => ({
  $type: 'blob',
  ref: { $link: cid },
  mimeType: 'image/png',
  size: 1,
})

const photo = (localPath: string): TumblrMedia =>
  ({ type: 'photo', url: `https://64.media.tumblr.com/${localPath}`, localPath, mimeType: 'image/png' }) as TumblrMedia

const post = (id: string, media: TumblrMedia[]): TumblrPost =>
  ({
    id,
    type: 'text',
    title: `Post ${id}`,
    body: '<p>Hello</p>',
    tags: [],
    date: '2024-03-10T12:00:00.000Z',
    media,
  }) as TumblrPost

describe('media blob refs (#249)', () => {
  it('keeps every uploaded blob each post links to, not just one', () => {
    const posts = [post('1', [photo('media/a.png'), photo('media/b.png'), photo('media/c.png')])]
    const uploaded = new Map<string, UploadedBlob>([
      ['media/a.png', { blob: blob('cid-a'), bytes: 100 }],
      ['media/b.png', { blob: blob('cid-b'), bytes: 100 }],
      ['media/c.png', { blob: blob('cid-c'), bytes: 100 }],
    ])
    const refs = pickMediaBlobs(posts, uploaded).get('1') ?? []
    assert.deepEqual(refs.map((b) => b.ref.$link), ['cid-a', 'cid-b', 'cid-c'])
  })

  it('deduplicates a blob shared by two media entries in one post', () => {
    const posts = [post('1', [photo('media/a.png'), photo('media/a.png')])]
    const uploaded = new Map<string, UploadedBlob>([['media/a.png', { blob: blob('cid-a'), bytes: 1 }]])
    assert.equal(pickMediaBlobs(posts, uploaded).get('1')?.length, 1)
  })

  it('leaves out media that was not uploaded, and posts without any', () => {
    const posts = [
      post('1', [photo('media/missing.png')]),
      post('2', [{ type: 'photo', url: 'https://remote.example/x.png' } as TumblrMedia]),
    ]
    const uploaded = new Map<string, UploadedBlob>()
    const refs = pickMediaBlobs(posts, uploaded)
    assert.equal(refs.has('1'), false)
    assert.equal(refs.has('2'), false)
  })

  it('sets mediaBlobs on the converted documents, separately from the cover image', () => {
    const posts = [post('1', [photo('media/a.png'), photo('media/b.png')])]
    const result = convertArchive(posts, {
      site: SITE,
      coverImages: new Map([['1', blob('cid-a')]]),
      mediaBlobs: new Map([['1', [blob('cid-a'), blob('cid-b')]]]),
    })
    const doc = result.documents[0]
    assert.equal((doc.coverImage as AtProtoBlobRef).ref.$link, 'cid-a')
    assert.deepEqual(doc.mediaBlobs?.map((b) => b.ref.$link), ['cid-a', 'cid-b'])
  })

  it('leaves mediaBlobs unset when a post has none', () => {
    const result = convertArchive([post('1', [])], { site: SITE })
    assert.equal(result.documents[0].mediaBlobs, undefined)
  })
})

const DID = 'did:plc:test'

interface FakeCall {
  nsid: string
  input: any
}

/** A stand-in for the lexicon client: records every call and can fail or hold a sidecar. */
function fakeClient(options: { sidecarExists?: boolean; failSidecarWrite?: boolean } = {}) {
  const calls: FakeCall[] = []
  return {
    calls,
    call: async (method: any, input: any) => {
      const nsid: string = method.$nsid
      calls.push({ nsid, input })
      if (nsid === 'com.atproto.repo.getRecord') {
        if (!options.sidecarExists) {
          throw Object.assign(new Error('RecordNotFound'), { error: 'RecordNotFound' })
        }
        return { uri: `at://${DID}/${input.collection}/${input.rkey}`, cid: 'bafysidecar', value: {} }
      }
      if (nsid === 'com.atproto.repo.putRecord') {
        if (input.collection === MEDIA_REFS_COLLECTION && options.failSidecarWrite) {
          throw new Error('record too large')
        }
        return { uri: `at://${DID}/${input.collection}/${input.rkey}`, cid: 'bafydoc' }
      }
      return {}
    },
  }
}

const doc = (blobs?: AtProtoBlobRef[]): StandardDocumentValue => ({
  $type: 'site.standard.document',
  site: `at://${DID}/site.standard.publication/pub`,
  title: 'Test post',
  publishedAt: '2026-01-01T00:00:00.000Z',
  path: '/test-post',
  ...(blobs ? { mediaBlobs: blobs } : {}),
}) as StandardDocumentValue

function publisherWith(client: ReturnType<typeof fakeClient>): StandardSitePublisher {
  const publisher = new StandardSitePublisher({ session: {} as any, onLog: () => {} })
  ;(publisher as any).client = client
  ;(publisher as any).did = DID
  return publisher
}

describe('publishDocument media references', () => {
  it('writes the sidecar before the document, pointing at the document URI', async () => {
    const client = fakeClient()
    const publisher = publisherWith(client)
    const result = await publisher.publishDocument(doc([blob('bafy1')]))

    const writes = client.calls.filter((c) => c.nsid === 'com.atproto.repo.putRecord')
    assert.equal(writes.length, 2)
    assert.equal(writes[0].input.collection, MEDIA_REFS_COLLECTION)
    assert.equal(writes[1].input.collection, 'site.standard.document')
    assert.equal(writes[0].input.rkey, writes[1].input.rkey)
    assert.equal(writes[0].input.record.document, result.uri)
    assert.deepEqual(writes[0].input.record.blobs, [blob('bafy1')])
  })

  it('does not write any media record when the document has no media', async () => {
    const client = fakeClient()
    await publisherWith(client).publishDocument(doc())
    assert.ok(!client.calls.some((c) => c.input?.collection === MEDIA_REFS_COLLECTION && c.nsid === 'com.atproto.repo.putRecord'))
  })

  it('removes a stale sidecar when a republish has no media', async () => {
    const client = fakeClient({ sidecarExists: true })
    await publisherWith(client).publishDocument(doc())
    const deletes = client.calls.filter((c) => c.nsid === 'com.atproto.repo.deleteRecord')
    assert.equal(deletes.length, 1)
    assert.equal(deletes[0].input.collection, MEDIA_REFS_COLLECTION)
  })

  it('does not delete anything when there is no stale sidecar', async () => {
    const client = fakeClient({ sidecarExists: false })
    await publisherWith(client).publishDocument(doc())
    assert.ok(!client.calls.some((c) => c.nsid === 'com.atproto.repo.deleteRecord'))
  })

  it('does not publish the post when its media references cannot be saved', async () => {
    const client = fakeClient({ failSidecarWrite: true })
    await assert.rejects(
      publisherWith(client).publishDocument(doc([blob('bafy1')])),
      (error: Error) => error.message.includes('Test post') && error.message.includes('not published'),
    )
    assert.ok(!client.calls.some((c) => c.nsid === 'com.atproto.repo.putRecord' && c.input.collection === 'site.standard.document'))
  })

  it('writes nothing in a dry run', async () => {
    const client = fakeClient({ sidecarExists: true })
    const result = await publisherWith(client).publishDocument(doc([blob('bafy1')]), true)
    assert.equal(client.calls.length, 0)
    assert.equal(result.cid, 'dry-run')
  })
})
