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
 * Collections: the page before which the next session of `story` starts counting. A given first
 * page counts itself as read (pages 10–25 are 16 pages); otherwise the story's last page so far.
 */
export function storyBase(story: string | undefined, before: ReadingLog[], storyStart?: number) {
  if (storyStart != null) return storyStart - 1
  let base: number | undefined
  for (const l of [...before].filter((x) => x.story === story).sort(byOrder)) {
    if (l.storyStart != null) base = l.storyStart - 1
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
  start?: number
  end?: number
  done: boolean
  logs: ReadingLog[]
}

/** Stories of a collection in the order they were started. */
export function storiesOf(logs: ReadingLog[]): StorySummary[] {
  const map = new Map<string, StorySummary>()
  for (const l of [...logs].sort(byOrder)) {
    if (!l.story) continue
    const s = map.get(l.story) ?? { title: l.story, pages: 0, firstDate: l.date, lastDate: l.date, done: false, logs: [] }
    s.pages += l.pages || 0
    s.lastDate = l.date
    if (l.storyStart != null && (s.start == null || l.storyStart < s.start)) s.start = l.storyStart
    if (l.position != null && (s.end == null || l.position > s.end)) s.end = l.position
    if (l.storyDone) s.done = true
    s.logs.push(l)
    map.set(l.story, s)
  }
  return [...map.values()]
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
