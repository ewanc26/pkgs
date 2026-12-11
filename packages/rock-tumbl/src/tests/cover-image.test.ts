import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { COVER_IMAGE_MAX_BYTES, pickCoverImages, type UploadedBlob } from '../media.js'
import { convertArchive } from '../convert.js'
import type { AtProtoBlobRef, TumblrMedia, TumblrPost } from '../types.js'

const SITE = 'https://blog.example'

const blob = (cid: string): AtProtoBlobRef => ({
  $type: 'blob',
  ref: { $link: cid },
  mimeType: 'image/png',
  size: 1,
})

const photo = (localPath: string, mimeType = 'image/png'): TumblrMedia =>
  ({ type: 'photo', url: `https://64.media.tumblr.com/${localPath}`, localPath, mimeType }) as TumblrMedia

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

describe('cover images', () => {
  it('picks the first uploaded image under the limit for each post', () => {
    const posts = [
      post('1', [photo('media/a.png'), photo('media/b.png')]),
      post('2', [photo('media/c.png')]),
    ]
    const uploaded = new Map<string, UploadedBlob>([
      ['media/a.png', { blob: blob('cid-a'), bytes: 100 }],
      ['media/b.png', { blob: blob('cid-b'), bytes: 100 }],
      ['media/c.png', { blob: blob('cid-c'), bytes: 100 }],
    ])
    const covers = pickCoverImages(posts, uploaded)
    assert.equal(covers.get('1')?.ref.$link, 'cid-a')
    assert.equal(covers.get('2')?.ref.$link, 'cid-c')
  })

  it('skips images at or over the 1 MB cover limit, and non-images', () => {
    const posts = [
      post('1', [
        photo('media/big.png'),
        photo('media/clip.mp4', 'video/mp4'),
        photo('media/ok.jpg', 'image/jpeg'),
      ]),
    ]
    const uploaded = new Map<string, UploadedBlob>([
      ['media/big.png', { blob: blob('cid-big'), bytes: COVER_IMAGE_MAX_BYTES }],
      ['media/clip.mp4', { blob: blob('cid-clip'), bytes: 10 }],
      ['media/ok.jpg', { blob: blob('cid-ok'), bytes: COVER_IMAGE_MAX_BYTES - 1 }],
    ])
    assert.equal(pickCoverImages(posts, uploaded).get('1')?.ref.$link, 'cid-ok')
  })

  it('leaves a post without a usable image without a cover', () => {
    const posts = [post('1', [photo('media/missing.png')]), post('2', [])]
    assert.equal(pickCoverImages(posts, new Map()).size, 0)
  })

  it('sets coverImage on the converted document only for posts with a cover', () => {
    const cover = blob('cid-a')
    const { documents } = convertArchive(
      [post('1', [photo('media/a.png')]), post('2', [])],
      { site: SITE, coverImages: new Map([['1', cover]]) },
    )
    const byTitle = new Map(documents.map((doc) => [doc.title, doc]))
    assert.deepEqual(byTitle.get('Post 1')?.coverImage, cover)
    assert.equal(byTitle.get('Post 2')?.coverImage, undefined)
  })
})
