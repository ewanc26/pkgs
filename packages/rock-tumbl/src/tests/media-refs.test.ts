import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { pickMediaBlobs, type UploadedBlob } from '../media.js'
import { convertArchive } from '../convert.js'
import type { AtProtoBlobRef, TumblrMedia, TumblrPost } from '../types.js'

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
