/**
 * @ewanc26/geode — import a ZIP of images as a Colibri Social emoji pack.
 *
 * Public API:
 *   readEmojiArchive(zip)        — read the emoji out of a ZIP (a Blob; works in browsers)
 *   readEmojiImage(file, path)   — read one image as a single emoji
 *   planImport(files, existing)  — decide what to write, given what the account has
 *   EmojiPublisher               — read the account's emoji and carry out a plan
 *
 * See README.md for usage and the CLI (`geode --help`).
 */

export {
  isClutter,
  readEmojiArchive,
  isImagePath,
  readEmojiImage,
  type EmojiArchive,
  type EmojiFile,
  type ReadOptions,
  type SkippedFile,
} from './archive.js'

export {
  BLUEMOJI,
  MAX_EMOJI_BYTES,
  itemRecord,
  packItemRecord,
  packRecord,
  recordUri,
  type BlobRef,
  type BluemojiItem,
  type BluemojiPack,
  type BluemojiPackItem,
  type EmojiMimeType,
} from './bluemoji.js'

export {
  EMOJI_NAME,
  blobCid,
  checkPackName,
  emojiNameFor,
  packNameFor,
  sniffImage,
  uniqueName,
} from './emoji.js'

export {
  emptyState,
  planImport,
  summarisePlan,
  type EmojiAction,
  type ExistingEmoji,
  type ExistingState,
  type ImportPlan,
  type PlanOptions,
  type PlannedEmoji,
  type PlanSummary,
} from './plan.js'

export {
  EmojiPublisher,
  blobRefCid,
  type AtprotoSession,
  type ImportProgress,
  type ImportResult,
  type PublisherConfig,
} from './publisher.js'
