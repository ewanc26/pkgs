/**
 * Writes an emoji pack to the signed-in account's repo through the PDS API:
 * a blob and a `blue.moji.collection.item` per emoji, one
 * `blue.moji.packs.pack`, and a `blue.moji.packs.packitem` per emoji in it.
 */

import { Client, type Agent } from '@atproto/lex'
import { com } from '@bsky/sdk/lexicons'
import { generateNextTID } from '@ewanc26/tid'
import { BLUEMOJI, itemRecord, packItemRecord, packRecord, recordUri, type BlobRef } from './bluemoji.js'
import type { EmojiFile } from './archive.js'
import type { ExistingState, ImportPlan } from './plan.js'
import { rateLimitRetry, type WaitHooks } from './rate-limit.js'

const TOOLKIT_USE = 'click.croft.toolkit.use'

/** A signed-in session: an `OAuthSession`, or any agent that knows its DID. */
export interface AtprotoSession extends Agent {
  readonly did: `did:${string}:${string}`
}

export interface PublisherConfig extends WaitHooks {
  session: AtprotoSession
  onLog?: (level: 'info' | 'warn' | 'error', message: string) => void
}

export interface ImportProgress {
  done: number
  total: number
}

export interface ImportResult {
  packUri: string
  created: number
  replaced: number
  kept: number
  conflicts: number
  added: number
  failed: Array<{ name: string; error: string }>
  cancelled: boolean
}

/** A CID from a blob ref, whichever shape it arrives in. */
export function blobRefCid(ref: unknown): string | undefined {
  if (typeof ref === 'string') return ref
  if (!ref || typeof ref !== 'object') return undefined
  const value = ref as Record<string, unknown>
  if (typeof value.$link === 'string') return value.$link
  if (typeof value.cid === 'string') return value.cid
  if (value.ref !== undefined) return blobRefCid(value.ref)
  // The lex client turns links into CID objects, whose string form is the CID.
  const text = String(ref)
  return /^b[a-z2-7]{20,}$/.test(text) ? text : undefined
}

export class EmojiPublisher {
  private readonly client: Client
  private readonly did: string
  private readonly send: ReturnType<typeof rateLimitRetry>

  constructor(private readonly config: PublisherConfig) {
    this.client = new Client(config.session)
    this.did = config.session.did
    this.send = rateLimitRetry(config)
  }

  getDid(): string {
    return this.did
  }

  private async list(collection: string): Promise<Array<{ uri: string; value: any }>> {
    const records: Array<{ uri: string; value: any }> = []
    let cursor: string | undefined
    do {
      const page = (await this.send(() =>
        (this.client as any).call(com.atproto.repo.listRecords.main, {
          repo: this.did,
          collection,
          limit: 100,
          cursor,
        }),
      )) as { records?: Array<{ uri: string; value: any }>; cursor?: string }
      records.push(...(page.records ?? []))
      cursor = page.records?.length ? page.cursor : undefined
    } while (cursor)
    return records
  }

  /** The emoji, packs and pack entries already in the account. */
  async readExisting(): Promise<ExistingState> {
    const [items, packs, memberships] = [
      await this.list(BLUEMOJI.item),
      await this.list(BLUEMOJI.pack),
      await this.list(BLUEMOJI.packItem),
    ]
    const state: ExistingState = { emojis: new Map(), packs: [], memberships: [] }
    for (const record of items) {
      const name = record.uri.split('/').pop()!
      const formats = (record.value?.formats ?? {}) as Record<string, unknown>
      const cids = Object.entries(formats)
        .filter(([key]) => key !== '$type')
        .map(([, ref]) => blobRefCid(ref))
        .filter((cid): cid is string => !!cid)
      state.emojis.set(name, { uri: record.uri, cids })
    }
    for (const record of packs) {
      if (typeof record.value?.name === 'string') state.packs.push({ uri: record.uri, name: record.value.name })
    }
    for (const record of memberships) {
      const { subject, pack } = record.value ?? {}
      if (typeof subject === 'string' && typeof pack === 'string') {
        state.memberships.push({ uri: record.uri, subject, pack })
      }
    }
    return state
  }

  /** Upload an image; `com.atproto.repo.uploadBlob` takes the raw bytes. */
  async uploadBlob(file: EmojiFile): Promise<BlobRef> {
    const session = this.config.session
    const response = await this.send(async () => {
      const attempt = await session.fetchHandler('/xrpc/com.atproto.repo.uploadBlob', {
        method: 'POST',
        headers: { 'Content-Type': file.mimeType },
        body: file.bytes as unknown as BodyInit,
      })
      if (attempt.status === 429) {
        throw Object.assign(new Error('Blob upload rate limited'), { status: 429, headers: attempt.headers })
      }
      return attempt
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(`Blob upload failed: ${response.status}${detail ? ` ${detail.slice(0, 200)}` : ''}`)
    }
    const body = (await response.json()) as { blob?: { ref?: unknown; mimeType?: string; size?: number } }
    const cid = blobRefCid(body.blob?.ref)
    if (!cid) throw new Error('Blob upload returned no CID')
    return { $type: 'blob', ref: { $link: cid }, mimeType: body.blob?.mimeType ?? file.mimeType, size: body.blob?.size ?? file.bytes.byteLength }
  }

  private async put(collection: string, rkey: string, record: object): Promise<string> {
    const response = (await this.send(() =>
      (this.client as any).call(com.atproto.repo.putRecord, { repo: this.did, collection, rkey, record }),
    )) as { uri?: string }
    if (!response?.uri) throw new Error(`Writing ${collection}/${rkey} returned no URI`)
    return response.uri
  }

  /**
   * Record the import in the account's croft.click toolkit usage
   * (`click.croft.toolkit.use`): only the number of emoji written and a time.
   */
  async logToolkitUse(recordsImported: number): Promise<void> {
    await this.send(() =>
      (this.client as any).call(com.atproto.repo.createRecord, {
        repo: this.did,
        collection: TOOLKIT_USE,
        record: {
          $type: TOOLKIT_USE,
          tool: { $type: 'click.croft.tools.geode', recordsImported },
          createdAt: new Date().toISOString(),
        },
      }),
    )
  }

  /**
   * Carry out a plan. Each emoji is written, then added to the pack, before the
   * next, so a stopped import leaves a usable pack and the next run finishes it.
   */
  async run(
    plan: ImportPlan,
    options: { dryRun?: boolean; onProgress?: (progress: ImportProgress) => void } = {},
  ): Promise<ImportResult> {
    const log = this.config.onLog
    const dryRun = options.dryRun ?? false
    const result: ImportResult = {
      packUri: plan.pack.existingUri ?? '',
      created: 0, replaced: 0, kept: 0, conflicts: 0, added: 0,
      failed: [],
      cancelled: false,
    }
    const createdAt = new Date().toISOString()

    if (!result.packUri && plan.emojis.some((emoji) => emoji.addToPack)) {
      const rkey = generateNextTID()
      result.packUri = recordUri(this.did, BLUEMOJI.pack, rkey)
      if (dryRun) log?.('info', `[DRY RUN] Would create the pack "${plan.pack.name}"`)
      else {
        await this.put(BLUEMOJI.pack, rkey, packRecord(plan.pack.name, createdAt, plan.pack.description))
        log?.('info', `Created the pack "${plan.pack.name}" (${result.packUri})`)
      }
    }

    const total = plan.emojis.length
    for (const [index, { file, action, addToPack }] of plan.emojis.entries()) {
      if (this.config.isCancelled?.()) {
        result.cancelled = true
        break
      }
      options.onProgress?.({ done: index, total })
      const uri = recordUri(this.did, BLUEMOJI.item, file.name)
      try {
        if (action === 'conflict') {
          result.conflicts++
          log?.('warn', `:${file.name}: already exists with a different image; left alone (${file.path})`)
          continue
        }
        if (action === 'keep') result.kept++
        else {
          if (dryRun) log?.('info', `[DRY RUN] Would ${action === 'replace' ? 'replace' : 'add'} :${file.name}:`)
          else {
            const blob = await this.uploadBlob(file)
            await this.put(BLUEMOJI.item, file.name, itemRecord(file.name, blob, createdAt))
          }
          if (action === 'replace') result.replaced++
          else result.created++
        }
        if (addToPack) {
          if (!dryRun) {
            await this.put(BLUEMOJI.packItem, generateNextTID(), packItemRecord(uri, result.packUri, new Date().toISOString()))
          }
          result.added++
        }
      } catch (error) {
        if (this.config.isCancelled?.()) {
          result.cancelled = true
          break
        }
        const message = (error as Error).message
        result.failed.push({ name: file.name, error: message })
        log?.('error', `Could not import :${file.name}: (${file.path}): ${message}`)
      }
    }
    if (!result.cancelled) options.onProgress?.({ done: total, total })
    return result
  }
}
