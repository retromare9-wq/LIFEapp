import { db, type Book, type ReadingLog } from '../db'

/** Activities/to-dos with "lesen" in the title lead into the reading log. */
export const isReadingTitle = (title: string) => /\blesen\b/i.test(title)

export const byOrder = (a: ReadingLog, b: ReadingLog) => `${a.date}${a.createdAt}`.localeCompare(`${b.date}${b.createdAt}`)

/** Page reached after all given sessions (normal books, read front to back). */
export function currentPage(book: Book, logs: ReadingLog[]) {
  let pos = book.startPage ?? 0
  for (const l of [...logs].sort(byOrder)) pos = l.position ?? pos + (l.pages || 0)
  return pos
}

/**
 * How far through the book you are, in pages. Stories of a collection can be read in any order,
 * so there it is the pages already read plus the pages read in the app.
 */
export function bookProgress(book: Book, logs: ReadingLog[]) {
  if (!book.isCollection) return currentPage(book, logs)
  return (book.startPage ?? 0) + logs.reduce((s, l) => s + (l.pages || 0), 0)
}

export const pageFromPercent = (book: Book, percent: number) =>
  book.totalPages ? Math.round((book.totalPages * percent) / 100) : undefined

/**
 * Collections: the page before which the next session of `story` starts counting: the story's
 * last page reached so far, or the page before its first page (pages 10–25 are 16 pages).
 */
export function storyBase(story: string | undefined, before: ReadingLog[], storyStart?: number) {
  const earlier = [...before].filter((x) => x.story === story).sort(byOrder)
  const start = storyStart ?? earlier.find((l) => l.storyStart != null)?.storyStart
  let base = start != null ? start - 1 : undefined
  for (const l of earlier) {
    if (l.position != null) base = l.position
    else if (base != null) base += l.pages || 0
  }
  return base
}

/**
 * Re-derives the pages of every session from the reached positions, so editing or deleting
 * an earlier session keeps the following ones consistent.
 */
export async function recomputeBook(bookId: number) {
  const book = await db.books.get(bookId)
  if (!book) return
  const logs = (await db.readingLogs.where('bookId').equals(bookId).toArray()).sort(byOrder)
  let pos = book.startPage ?? 0
  for (const [i, l] of logs.entries()) {
    if (l.position == null) {
      pos += l.pages || 0
      continue
    }
    const base = book.isCollection ? storyBase(l.story, logs.slice(0, i), l.storyStart) : pos
    const pages = base == null ? l.pages : Math.max(0, l.position - base)
    if (pages !== l.pages) await db.readingLogs.update(l.id!, { pages })
    pos = l.position
  }
}

export interface StorySummary {
  title: string
  pages: number
  firstDate: string
  lastDate: string
  /** first and last page of the story in the book */
  start?: number
  end?: number
  /** highest page reached */
  reached?: number
  done: boolean
  logs: ReadingLog[]
}

/** Stories of a collection in book order (by first page); stories without page numbers follow in reading order. */
export function storiesOf(logs: ReadingLog[]): StorySummary[] {
  const map = new Map<string, StorySummary>()
  for (const l of [...logs].sort(byOrder)) {
    if (!l.story) continue
    const s = map.get(l.story) ?? { title: l.story, pages: 0, firstDate: l.date, lastDate: l.date, done: false, logs: [] }
    s.pages += l.pages || 0
    s.lastDate = l.date
    if (l.storyStart != null) s.start = l.storyStart
    if (l.storyEnd != null) s.end = l.storyEnd
    if (l.position != null && (s.reached == null || l.position > s.reached)) s.reached = l.position
    // The "read to the end" flag only counts for sessions without page numbers.
    if (l.storyDone && l.position == null) s.done = true
    s.logs.push(l)
    map.set(l.story, s)
  }
  for (const s of map.values()) if (s.end != null && s.reached != null && s.reached >= s.end) s.done = true
  return [...map.values()].sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity) || a.firstDate.localeCompare(b.firstDate))
}

/**
 * Finishing a book means reading it to the end: the pages left up to the page count are added as
 * one last session, so progress reaches 100 %.
 */
export async function addRemainingPages(book: Book, date: string) {
  if (!book.totalPages) return 0
  const logs = await db.readingLogs.where('bookId').equals(book.id!).toArray()
  const remaining = book.totalPages - bookProgress(book, logs)
  if (remaining <= 0) return 0
  await db.readingLogs.add({
    bookId: book.id!, date, createdAt: new Date().toISOString(), isRemainder: true,
    ...(book.isCollection ? { pages: remaining } : { pages: remaining, position: book.totalPages }),
  })
  await recomputeBook(book.id!)
  return remaining
}

/** Pages of a story done so far and its share of the story's length. */
export function storyProgress(s: Pick<StorySummary, 'start' | 'end' | 'reached' | 'pages' | 'done'>) {
  const length = s.start != null && s.end != null && s.end >= s.start ? s.end - s.start + 1 : undefined
  const done = s.reached != null && s.start != null ? Math.max(0, s.reached - s.start + 1) : s.pages
  const capped = length != null ? Math.min(length, done) : done
  return { length, done: capped, percent: length ? Math.round((100 * capped) / length) : s.done ? 100 : undefined }
}
