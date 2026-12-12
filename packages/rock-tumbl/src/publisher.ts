/**
 * Standard.site publisher.
 *
 * Publishes `site.standard.publication` and `site.standard.document` records to
 * an AT Protocol PDS using @atproto/lex. Document record keys are derived
 * deterministically from the document path, so re-importing the same archive
 * updates existing records instead of creating duplicates. Publication keys use
 * the current time. Media blobs are uploaded with
 * `com.atproto.repo.uploadBlob` and served back through
 * `com.atproto.sync.getBlob`.
 */

import { Client, type Agent } from '@atproto/lex'
import { resolveIdentity } from '@ewanc26/croft-click-core'
import { com } from '@bsky/sdk/lexicons'
import { createHash } from 'node:crypto'
import { generateNextTID } from '@ewanc26/tid'
import { buildPublicationValue, PUBLICATION_COLLECTION, type PublicationInput } from './publication.js'
import { rateLimitRetry, type WaitHooks } from './rate-limit.js'
import type { AtProtoBlobRef, StandardDocumentValue } from './types.js'

const DOCUMENT_COLLECTION = 'site.standard.document'

/**
 * Sidecar record listing the blobs a document's media links point at, keyed
 * like the document. The PDS keeps a blob while any record references it, and
 * the Standard.site document only references its cover image, so without this
 * record uploaded media is garbage-collected (#249).
 */
export const MEDIA_REFS_COLLECTION = 'click.croft.rockTumbl.mediaRefs'

// AT Protocol's base-32 alphabet, shared with TIDs. Using it keeps generated
// record keys the same shape and character set as the TIDs other clients use.
const S32 = '234567abcdefghijklmnopqrstuvwxyz'
const RECORD_KEY_LENGTH = 13

/**
 * A signed-in AT Protocol session: an `OAuthSession` from
 * `@atproto/oauth-client-node` (what the CLI uses), or any other session that
 * knows its DID and authenticates requests to its PDS.
 */
export interface AtprotoSession extends Agent {
  readonly did: `did:${string}:${string}`
}

export interface PublisherConfig extends WaitHooks {
  session: AtprotoSession
  onLog?: (level: 'info' | 'warn' | 'error', msg: string) => void
}

export interface PublishResult {
  uri: string
  cid: string
}

export interface PublishProgress {
  onLog?: (level: 'info' | 'warn' | 'error', msg: string) => void
}

/**
 * Deterministic record key for a document.
 *
 * Re-importing an archive must not duplicate records, so the key is derived
 * from the document's stable path (which itself comes from the Tumblr post id
 * or slug). The result is 13 base-32 characters — the same shape as a TID — so
 * clients that assume TID-style keys keep working.
 */
export function documentRecordKey(doc: StandardDocumentValue): string {
  const identity = doc.path?.trim() || `${doc.publishedAt}\n${doc.title}`
  const digest = createHash('sha256').update(identity).digest()

  let key = ''
  let bits = 0
  let value = 0
  for (const byte of digest) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5 && key.length < RECORD_KEY_LENGTH) {
      bits -= 5
      key += S32[(value >>> bits) & 31]
    }
    if (key.length === RECORD_KEY_LENGTH) break
  }
  // A TID encodes 64 bits in 13 base-32 characters, so the top bit of the
  // first character must be clear: valid TIDs start with one of the first 16
  // symbols. The raw digest uses all 5 bits of the first character, which the
  // PDS rejects with "Invalid TID string format" for about half of all keys.
  // Masking the first character keeps keys that were already valid unchanged,
  // so re-imports stay idempotent for records published before this fix.
  return S32[S32.indexOf(key[0]) & 15] + key.slice(1)
}

export class StandardSitePublisher {
  private client: Client | null = null
  private session: AtprotoSession | null = null
  private did: string | null = null
  private pdsUrl: string | null = null

  /** Waits out a rate limit and resends, for every write. */
  private readonly send: ReturnType<typeof rateLimitRetry>

  constructor(private readonly config: PublisherConfig) {
    this.send = rateLimitRetry(config)
  }

  /** Use the configured session, and find the PDS it publishes to. Call once before publishing. */
  async connect(): Promise<void> {
    const { session } = this.config
    const { pds } = await resolveIdentity(session.did)
    this.client = new Client(session)
    this.session = session
    this.did = session.did
    this.pdsUrl = pds.replace(/\/+$/, '')
    this.config.onLog?.('info', `Publishing as ${this.did} (${this.pdsUrl})`)
  }

  /**
   * Create a site.standard.publication record.
   * Returns the new record's AT URI and CID.
   */
  async createPublication(input: PublicationInput, dryRun = false): Promise<PublishResult> {
    if (!this.client || !this.did) throw new Error('Not connected — call connect() first')

    const value = buildPublicationValue(input)
    const rkey = generateNextTID()
    const uri = `at://${this.did}/${PUBLICATION_COLLECTION}/${rkey}`

    if (dryRun) {
      this.config.onLog?.(
        'info',
        `[DRY RUN] Would create ${PUBLICATION_COLLECTION}/${rkey}: ${value.name}`,
      )
      return { uri, cid: 'dry-run' }
    }

    const response = await this.send(() =>
      (this.client as any).call(com.atproto.repo.createRecord, {
        repo: this.did,
        collection: PUBLICATION_COLLECTION,
        rkey,
        record: value,
      }),
    )

    const createdUri = (response as any)?.uri
    const cid = (response as any)?.cid
    if (!createdUri || !cid) throw new Error(`Publish returned no uri/cid for ${value.name}`)

    this.config.onLog?.('info', `Created publication ${createdUri}`)
    return { uri: createdUri, cid }
  }

  /**
   * Publish a single site.standard.document record.
   *
   * Uses `putRecord` with a deterministic key, so a re-import updates the
   * existing record rather than creating a duplicate. Returns the record's AT
   * URI and CID.
   */
  async publishDocument(doc: StandardDocumentValue, dryRun = false): Promise<PublishResult> {
    if (!this.client || !this.did) throw new Error('Not connected — call connect() first')

    const rkey = documentRecordKey(doc)

    const value: Record<string, unknown> = {
      $type: DOCUMENT_COLLECTION,
      site: doc.site,
      title: doc.title,
      publishedAt: doc.publishedAt,
    }
    if (doc.path) value.path = doc.path
    if (doc.description) value.description = doc.description
    if (doc.updatedAt) value.updatedAt = doc.updatedAt
    if (doc.tags) value.tags = doc.tags
    if (doc.textContent) value.textContent = doc.textContent
    if (doc.content) value.content = doc.content
    if (doc.bskyPostRef) value.bskyPostRef = doc.bskyPostRef
    if (doc.coverImage) value.coverImage = doc.coverImage
    if (doc.preferences) value.preferences = doc.preferences

    const documentUri = `at://${this.did}/${DOCUMENT_COLLECTION}/${rkey}`

    if (dryRun) {
      this.config.onLog?.(
        'info',
        `[DRY RUN] Would write ${DOCUMENT_COLLECTION}/${rkey}: ${doc.title}`,
      )
      return { uri: documentUri, cid: 'dry-run' }
    }

    // The media references go first. If this fails, the post is not published
    // and a re-run retries both writes. Writing the document first could leave
    // a published post whose media the PDS later deletes.
    await this.writeMediaRefs(rkey, documentUri, doc)

    const response = await this.send(() =>
      (this.client as any).call(com.atproto.repo.putRecord, {
        repo: this.did,
        collection: DOCUMENT_COLLECTION,
        rkey,
        record: value,
      }),
    )

    const uri = (response as any)?.uri
    const cid = (response as any)?.cid
    if (!uri || !cid) throw new Error(`Publish returned no uri/cid for ${doc.title}`)

    this.config.onLog?.('info', `Wrote ${uri}`)

    return { uri, cid }
  }

  /**
   * Keep a document's uploaded media on the PDS. A document with media gets a
   * sidecar record that lists its blobs. A document without media drops any
   * sidecar left by an earlier publish, so its blobs can be collected.
   */
  private async writeMediaRefs(rkey: string, documentUri: string, doc: StandardDocumentValue): Promise<void> {
    const client = this.client as any

    if (!doc.mediaBlobs?.length) {
      if (await this.mediaRefsExist(rkey)) {
        await this.send(() =>
          client.call(com.atproto.repo.deleteRecord, {
            repo: this.did,
            collection: MEDIA_REFS_COLLECTION,
            rkey,
          }),
        )
        this.config.onLog?.('info', `Removed media references for ${rkey}: no media now`)
      }
      return
    }

    try {
      await this.send(() =>
        client.call(com.atproto.repo.putRecord, {
          repo: this.did,
          collection: MEDIA_REFS_COLLECTION,
          rkey,
          record: {
            $type: MEDIA_REFS_COLLECTION,
            document: documentUri,
            blobs: doc.mediaBlobs,
          },
        }),
      )
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(
        `Could not save the media references for "${doc.title}" (${rkey}), so the post was not published. Run the same command again. ${reason}`,
      )
    }
    this.config.onLog?.('info', `Kept ${doc.mediaBlobs.length} media blob(s) for ${rkey}`)
  }

  private async mediaRefsExist(rkey: string): Promise<boolean> {
    try {
      await this.send(() =>
        (this.client as any).call(com.atproto.repo.getRecord, {
          repo: this.did,
          collection: MEDIA_REFS_COLLECTION,
          rkey,
        }),
      )
      return true
    } catch (error) {
      const code = String((error as any)?.error ?? '')
      const message = error instanceof Error ? error.message : ''
      if (code === 'RecordNotFound' || message.includes('RecordNotFound')) return false
      throw error
    }
  }

  /**
   * Record a run in the account's croft.click toolkit usage
   * (`click.croft.toolkit.use`): only the number of documents and a time.
   */
  async logToolkitUse(documentsConverted: number): Promise<void> {
    if (!this.client || !this.did) throw new Error('Not connected — call connect() first')
    await this.send(() =>
      (this.client as any).call(com.atproto.repo.createRecord, {
        repo: this.did,
        collection: 'click.croft.toolkit.use',
        record: {
          $type: 'click.croft.toolkit.use',
          tool: { $type: 'click.croft.tools.rockTumbl', documentsConverted },
          createdAt: new Date().toISOString(),
        },
      }),
    )
  }

  /**
   * Upload raw bytes to the PDS and return the blob reference used in records.
   * `com.atproto.repo.uploadBlob` takes the bytes directly, with the blob's
   * MIME type in Content-Type — not a multipart form.
   */
  async uploadBlob(data: Uint8Array, mimeType: string, dryRun = false): Promise<AtProtoBlobRef> {
    if (dryRun) {
      return { $type: 'blob', ref: { $link: 'dry-run' }, mimeType, size: data.byteLength }
    }
    if (!this.session || !this.pdsUrl) throw new Error('Not connected — call connect() first')

    const session = this.session
    const response = await this.send(async () => {
      const attempt = await session.fetchHandler('/xrpc/com.atproto.repo.uploadBlob', {
        method: 'POST',
        headers: { 'Content-Type': mimeType },
        body: data as unknown as BodyInit,
      })
      if (attempt.status === 429) {
        throw Object.assign(new Error('Blob upload rate limited'), {
          status: 429,
          headers: attempt.headers,
        })
      }
      return attempt
    })

    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(
        `Blob upload failed: ${response.status}${detail ? ` ${detail.slice(0, 200)}` : ''}`,
      )
    }

    const body = (await response.json()) as { blob?: AtProtoBlobRef }
    if (!body.blob?.ref?.$link) throw new Error('Blob upload returned no CID')
    return body.blob
  }

  /** Public URL for an uploaded blob. */
  getBlobUrl(cid: string): string {
    if (!this.did || !this.pdsUrl) throw new Error('Not connected — call connect() first')
    return (
      `${this.pdsUrl}/xrpc/com.atproto.sync.getBlob` +
      `?did=${encodeURIComponent(this.did)}&cid=${encodeURIComponent(cid)}`
    )
  }

  getDid(): string | null {
    return this.did
  }

  getPdsUrl(): string | null {
    return this.pdsUrl
  }
}
