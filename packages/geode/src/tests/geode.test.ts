import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { BlobWriter, Uint8ArrayReader, ZipWriter } from '@zip.js/zip.js'
import { isImagePath, readEmojiArchive, readEmojiImage, type EmojiFile } from '../archive.js'
import { BLUEMOJI, itemRecord, packItemRecord, packRecord } from '../bluemoji.js'
import { blobCid, checkPackName, emojiNameFor, packNameFor, sniffImage, uniqueName } from '../emoji.js'
import { emptyState, planImport, summarisePlan, type ExistingState } from '../plan.js'
import { blobRefCid, EmojiPublisher, type AtprotoSession } from '../publisher.js'

const DID = 'did:plc:test'
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
const GIF = new TextEncoder().encode('GIF89a......')
const WEBP = new Uint8Array([...new TextEncoder().encode('RIFF'), 0, 0, 0, 0, ...new TextEncoder().encode('WEBPVP8 ')])

async function zipOf(files: Record<string, Uint8Array>): Promise<Blob> {
  const writer = new ZipWriter(new BlobWriter('application/zip'))
  for (const [name, bytes] of Object.entries(files)) await writer.add(name, new Uint8ArrayReader(bytes))
  return writer.close()
}

function file(name: string, cid = `cid-${name}`): EmojiFile {
  return { path: `${name}.png`, name, mimeType: 'image/png', bytes: PNG, cid }
}

describe('emoji names', () => {
  it('turns file names into Colibri emoji names', () => {
    assert.equal(emojiNameFor('Party Parrot.gif'), 'party_parrot')
    assert.equal(emojiNameFor('cats/Blob-Cat (1).PNG'), 'blob_cat_1')
    assert.equal(emojiNameFor('café.webp'), 'cafe')
    assert.equal(emojiNameFor('wave.png', 'blob_'), 'blob_wave')
    assert.equal(emojiNameFor(`${'a'.repeat(40)}.png`), 'a'.repeat(32))
    assert.equal(emojiNameFor('x.png'), undefined)
    assert.equal(emojiNameFor('😀.png'), undefined)
  })

  it('suffixes a name already taken, within 32 characters', () => {
    assert.equal(uniqueName('cat', new Set()), 'cat')
    assert.equal(uniqueName('cat', new Set(['cat', 'cat_2'])), 'cat_3')
    const long = 'a'.repeat(32)
    assert.equal(uniqueName(long, new Set([long])), `${'a'.repeat(30)}_2`)
  })

  it('names the pack after the ZIP', () => {
    assert.equal(packNameFor('/downloads/blob_cats.zip'), 'blob cats')
    assert.equal(packNameFor('.zip'), 'Emoji')
    assert.equal(checkPackName('  Blobs  '), 'Blobs')
    assert.throws(() => checkPackName('   '))
    assert.throws(() => checkPackName('x'.repeat(65)))
  })
})

describe('images', () => {
  it('recognises PNG, GIF and WebP by their bytes', () => {
    assert.equal(sniffImage(PNG), 'image/png')
    assert.equal(sniffImage(GIF), 'image/gif')
    assert.equal(sniffImage(WEBP), 'image/webp')
    assert.equal(sniffImage(new TextEncoder().encode('<svg></svg>')), undefined)
  })

  it('computes the CID a PDS gives a blob', async () => {
    // The well-known CID of an empty raw block.
    assert.equal(await blobCid(new Uint8Array()), 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku')
  })

  it('reads blob refs in every shape they arrive in', () => {
    assert.equal(blobRefCid({ $type: 'blob', ref: { $link: 'bafyabc' } }), 'bafyabc')
    assert.equal(blobRefCid({ ref: { toString: () => 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku' } }),
      'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku')
    assert.equal(blobRefCid({ cid: 'bafyold' }), 'bafyold')
    assert.equal(blobRefCid(null), undefined)
  })
})

describe('reading a ZIP', () => {
  it('keeps images, skips everything else, and resolves clashing names', async () => {
    const zip = await zipOf({
      'pack/Party Parrot.gif': GIF,
      'pack/party-parrot.png': PNG,
      'pack/wave.webp': WEBP,
      'pack/readme.txt': new TextEncoder().encode('hello'),
      'pack/fake.png': new TextEncoder().encode('not really'),
      'pack/huge.png': new Uint8Array(128_001),
      'pack/x.png': PNG,
      '__MACOSX/pack/._wave.webp': PNG,
      'pack/.DS_Store': new Uint8Array(4),
    })
    const archive = await readEmojiArchive(zip)
    assert.deepEqual(
      archive.emojis.map((e) => [e.path, e.name, e.mimeType]),
      [
        ['pack/Party Parrot.gif', 'party_parrot', 'image/gif'],
        ['pack/party-parrot.png', 'party_parrot_2', 'image/png'],
        ['pack/wave.webp', 'wave', 'image/webp'],
      ],
    )
    assert.deepEqual(archive.renamed, [{ path: 'pack/party-parrot.png', from: 'party_parrot', to: 'party_parrot_2' }])
    assert.deepEqual(
      archive.skipped.map((s) => s.path).sort(),
      ['pack/fake.png', 'pack/huge.png', 'pack/readme.txt', 'pack/x.png'],
    )
    assert.equal(archive.emojis[1]!.cid, await blobCid(PNG))
  })
})

describe('reading a single image', () => {
  it('imports one image as one emoji, named after the file', async () => {
    const archive = await readEmojiImage(new Blob([PNG]), 'pics/Party Parrot.png', { prefix: 'blob_' })
    assert.deepEqual(archive.skipped, [])
    assert.equal(archive.emojis.length, 1)
    assert.equal(archive.emojis[0]!.name, 'blob_party_parrot')
    assert.equal(archive.emojis[0]!.mimeType, 'image/png')
    assert.equal(archive.emojis[0]!.cid, await blobCid(PNG))
  })

  it('skips a file that is not a real image, a non-image name, or one that is too large', async () => {
    assert.equal((await readEmojiImage(new Blob([PNG]), 'notes.txt')).skipped[0]!.reason, 'not a PNG, WebP or GIF')
    assert.equal((await readEmojiImage(new Blob(['not really']), 'fake.png')).skipped[0]!.reason, 'not a PNG, WebP or GIF')
    assert.match((await readEmojiImage(new Blob([PNG]), 'big.png', { maxBytes: 4 })).skipped[0]!.reason, /larger than/)
    assert.equal((await readEmojiImage(new Blob([PNG]), 'x.png')).emojis.length, 0)
  })

  it('tells an image path from a ZIP path, and names the pack without its extension', () => {
    assert.equal(isImagePath('party-parrot.GIF'), true)
    assert.equal(isImagePath('blobcats.zip'), false)
    assert.equal(packNameFor('/downloads/party-parrot.gif'), 'party parrot')
  })
})

describe('Bluemoji records', () => {
  it('match what Colibri writes', () => {
    const blob = { $type: 'blob' as const, ref: { $link: 'bafyimg' }, mimeType: 'image/gif', size: 10 }
    assert.deepEqual(itemRecord('party_parrot', blob, '2026-01-01T00:00:00.000Z'), {
      $type: 'blue.moji.collection.item',
      name: ':party_parrot:',
      createdAt: '2026-01-01T00:00:00.000Z',
      formats: { $type: 'blue.moji.collection.item#formats_v1', original: blob, gif_128: blob },
    })
    assert.deepEqual(packRecord('Blobs', 'now'), { $type: 'blue.moji.packs.pack', name: 'Blobs', createdAt: 'now' })
    assert.deepEqual(packRecord('Blobs', 'now', 'Round').description, 'Round')
    assert.deepEqual(packItemRecord('at://e', 'at://p', 'now'), {
      $type: 'blue.moji.packs.packitem', subject: 'at://e', pack: 'at://p', createdAt: 'now',
    })
  })
})

describe('planning', () => {
  const existing = (): ExistingState => ({
    emojis: new Map([
      ['same', { uri: `at://${DID}/${BLUEMOJI.item}/same`, cids: ['cid-same'] }],
      ['other', { uri: `at://${DID}/${BLUEMOJI.item}/other`, cids: ['cid-something-else'] }],
    ]),
    packs: [{ uri: `at://${DID}/${BLUEMOJI.pack}/p1`, name: 'Blobs' }],
    memberships: [{ uri: 'at://m1', subject: `at://${DID}/${BLUEMOJI.item}/same`, pack: `at://${DID}/${BLUEMOJI.pack}/p1` }],
  })

  it('creates new emoji, keeps imported ones and leaves name clashes alone', () => {
    const plan = planImport([file('new'), file('same'), file('other')], existing(), DID, { packName: 'Blobs' })
    assert.equal(plan.pack.existingUri, `at://${DID}/${BLUEMOJI.pack}/p1`)
    assert.deepEqual(plan.emojis.map((e) => [e.file.name, e.action, e.addToPack]), [
      ['new', 'create', true],
      ['same', 'keep', false],
      ['other', 'conflict', false],
    ])
    assert.deepEqual(summarisePlan(plan), { create: 1, keep: 1, replace: 0, conflict: 1, addToPack: 1 })
  })

  it('replaces clashes with --overwrite, and starts a new pack under a new name', () => {
    const plan = planImport([file('same'), file('other')], existing(), DID, { packName: 'New', overwrite: true })
    assert.equal(plan.pack.existingUri, undefined)
    assert.deepEqual(plan.emojis.map((e) => [e.action, e.addToPack]), [['keep', true], ['replace', true]])
  })
})

describe('publishing', () => {
  const session = { did: DID, fetchHandler: async () => new Response('{}') } as unknown as AtprotoSession

  function fakePublisher(isCancelled = () => false) {
    const writes: Array<[string, string, any]> = []
    const publisher = new EmojiPublisher({ session, isCancelled })
    Object.assign(publisher, {
      put: async (collection: string, rkey: string, record: object) => {
        writes.push([collection, rkey, record])
        return `at://${DID}/${collection}/${rkey}`
      },
      uploadBlob: async (f: EmojiFile) => ({ $type: 'blob', ref: { $link: f.cid }, mimeType: f.mimeType, size: 1 }),
    })
    return { publisher, writes }
  }

  it('writes the pack, then each emoji and its pack entry in order', async () => {
    const { publisher, writes } = fakePublisher()
    const plan = planImport([file('a'), file('b')], emptyState(), DID, { packName: 'Blobs' })
    const result = await publisher.run(plan)
    assert.deepEqual(writes.map(([c, rkey]) => (c === BLUEMOJI.item ? `${c}/${rkey}` : c)), [
      BLUEMOJI.pack,
      `${BLUEMOJI.item}/a`, BLUEMOJI.packItem,
      `${BLUEMOJI.item}/b`, BLUEMOJI.packItem,
    ])
    const packUri = `at://${DID}/${BLUEMOJI.pack}/${writes[0]![1]}`
    assert.equal(result.packUri, packUri)
    assert.equal(writes[2]![2].subject, `at://${DID}/${BLUEMOJI.item}/a`)
    assert.equal(writes[2]![2].pack, packUri)
    assert.deepEqual([result.created, result.added, result.failed.length], [2, 2, 0])
  })

  it('reads existing emoji as the lex client returns them, so a re-run keeps them', async () => {
    const publisher = new EmojiPublisher({ session })
    const cid = await blobCid(PNG)
    const link = { toString: () => cid }
    Object.assign(publisher, {
      list: async (collection: string) =>
        collection === BLUEMOJI.item
          ? [{ uri: `at://${DID}/${BLUEMOJI.item}/a`, value: { formats: { $type: BLUEMOJI.formatsV1, original: { ref: link }, png_128: { ref: link } } } }]
          : [],
    })
    const state = await publisher.readExisting()
    assert.deepEqual(state.emojis.get('a'), { uri: `at://${DID}/${BLUEMOJI.item}/a`, cids: [cid, cid] })
    const plan = planImport([file('a', cid)], state, DID, { packName: 'Blobs' })
    assert.equal(plan.emojis[0]!.action, 'keep')
  })

  it('logs toolkit usage with only the count', async () => {
    const publisher = new EmojiPublisher({ session })
    const calls: any[] = []
    Object.assign(publisher, { client: { call: async (_method: unknown, input: unknown) => { calls.push(input); return {} } } })
    await publisher.logToolkitUse(3)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].collection, 'click.croft.toolkit.use')
    assert.deepEqual(calls[0].record.tool, { $type: 'click.croft.tools.geode', recordsImported: 3 })
    assert.equal(calls[0].repo, DID)
  })

  it('writes nothing in a dry run', async () => {
    const { publisher, writes } = fakePublisher()
    const result = await publisher.run(planImport([file('a')], emptyState(), DID, { packName: 'Blobs' }), { dryRun: true })
    assert.equal(writes.length, 0)
    assert.equal(result.created, 1)
  })

  it('does not create an empty pack when every emoji clashes', async () => {
    const { publisher, writes } = fakePublisher()
    const state = emptyState()
    state.emojis.set('a', { uri: `at://${DID}/${BLUEMOJI.item}/a`, cids: ['different'] })
    const result = await publisher.run(planImport([file('a')], state, DID, { packName: 'Blobs' }))
    assert.equal(writes.length, 0)
    assert.equal(result.conflicts, 1)
  })

  it('stops when cancelled', async () => {
    let calls = 0
    const { publisher, writes } = fakePublisher(() => ++calls > 1)
    const result = await publisher.run(planImport([file('a'), file('b')], emptyState(), DID, { packName: 'Blobs' }))
    assert.equal(result.cancelled, true)
    assert.equal(writes.filter(([c]) => c === BLUEMOJI.item).length, 1)
  })
})
