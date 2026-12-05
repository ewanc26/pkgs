/** What Bismuth offers, declared once for its terminal wizard, `--help` and bismuth-web. */

export type Task = 'convert' | 'fetch'

export const TASKS: readonly { value: Task; label: string; hint: string }[] = [
  { value: 'convert', label: 'Convert a document', hint: 'One JSON record to Markdown' },
  { value: 'fetch', label: 'Fetch a publication', hint: 'Every document in a publication, as Markdown files' },
]

/** The record types Bismuth converts. */
export const FORMATS: readonly { value: string; label: string }[] = [
  { value: 'site.standard.document', label: 'Standard.site' },
  { value: 'pub.leaflet.content', label: 'Leaflet' },
  { value: 'blog.pckt.content', label: 'Pckt' },
  { value: 'app.offprint.content', label: 'Offprint' },
]
