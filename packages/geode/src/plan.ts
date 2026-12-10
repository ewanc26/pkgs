/**
 * Deciding what to write, given what the account already has.
 *
 * An emoji's record key is its name, so writing blindly would replace an
 * emoji the user already has under that name. Packs and pack entries have
 * time-based keys, so writing blindly would duplicate them on every run.
 * Planning first keeps an import safe to run again: it picks up where it
 * stopped and never duplicates.
 */

import type { EmojiFile } from './archive.js'

export interface ExistingEmoji {
  uri: string
  /** Every blob CID the record points at. */
  cids: string[]
}

export interface ExistingState {
  /** By emoji name. */
  emojis: Map<string, ExistingEmoji>
  packs: Array<{ uri: string; name: string }>
  memberships: Array<{ uri: string; subject: string; pack: string }>
}

export type EmojiAction =
  /** No emoji by this name yet. */
  | 'create'
  /** The same image is already there under this name. */
  | 'keep'
  /** A different image has this name, and --overwrite was given. */
  | 'replace'
  /** A different image has this name; left alone. */
  | 'conflict'

export interface PlannedEmoji {
  file: EmojiFile
  action: EmojiAction
  /** Whether it still needs adding to the pack. */
  addToPack: boolean
}

export interface ImportPlan {
  pack: { name: string; description?: string; existingUri?: string }
  emojis: PlannedEmoji[]
}

export interface PlanOptions {
  packName: string
  description?: string
  /** Replace emoji that share a name with a different image. */
  overwrite?: boolean
}

export function emptyState(): ExistingState {
  return { emojis: new Map(), packs: [], memberships: [] }
}

export function planImport(
  files: EmojiFile[],
  existing: ExistingState,
  did: string,
  options: PlanOptions,
): ImportPlan {
  const pack = existing.packs.find((entry) => entry.name === options.packName)
  const inPack = new Set(
    pack ? existing.memberships.filter((m) => m.pack === pack.uri).map((m) => m.subject) : [],
  )

  const emojis = files.map((file): PlannedEmoji => {
    const current = existing.emojis.get(file.name)
    const action: EmojiAction = !current
      ? 'create'
      : current.cids.includes(file.cid)
        ? 'keep'
        : options.overwrite
          ? 'replace'
          : 'conflict'
    const uri = current?.uri ?? `at://${did}/blue.moji.collection.item/${file.name}`
    return { file, action, addToPack: action !== 'conflict' && !inPack.has(uri) }
  })

  return {
    pack: { name: options.packName, description: options.description, existingUri: pack?.uri },
    emojis,
  }
}

export interface PlanSummary {
  create: number
  keep: number
  replace: number
  conflict: number
  addToPack: number
}

export function summarisePlan(plan: ImportPlan): PlanSummary {
  const summary: PlanSummary = { create: 0, keep: 0, replace: 0, conflict: 0, addToPack: 0 }
  for (const emoji of plan.emojis) {
    summary[emoji.action]++
    if (emoji.addToPack) summary.addToPack++
  }
  return summary
}
