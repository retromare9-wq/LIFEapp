import { addDays, endOfMonth, endOfWeek, format, getDaysInMonth, startOfMonth, startOfWeek } from 'date-fns'
import { de } from 'date-fns/locale'
import { db, type MoodLevel, type Todo } from '../db'
import { daysBetween, fromKey, shiftKey, toKey, todayKey } from './date'
import { doneDay } from './todo'
import { bookProgress } from './reading'

export type PeriodKind = 'week' | 'month' | 'year'

export interface Period {
  kind: PeriodKind
  start: string
  end: string
  label: string
  /** chart buckets: days for week and month, months for a year */
  buckets: { key: string; label: string; start: string; end: string }[]
}

/** The week (Mon–Sun), month or year containing `anchor`. */
export function periodOf(kind: PeriodKind, anchor: string): Period {
  const d = fromKey(anchor)
  if (kind === 'week') {
    const s = startOfWeek(d, { weekStartsOn: 1 })
    const days = Array.from({ length: 7 }, (_, i) => toKey(addDays(s, i)))
    return {
      kind, start: days[0], end: days[6],
      label: `${format(s, 'dd.MM.')} – ${format(endOfWeek(d, { weekStartsOn: 1 }), 'dd.MM.yyyy')}`,
      buckets: days.map((k) => ({ key: k, label: format(fromKey(k), 'EEEEEE', { locale: de }), start: k, end: k })),
    }
  }
  if (kind === 'month') {
    const s = startOfMonth(d)
    const days = Array.from({ length: getDaysInMonth(s) }, (_, i) => toKey(addDays(s, i)))
    return {
      kind, start: days[0], end: days[days.length - 1],
      label: format(s, 'LLLL yyyy', { locale: de }),
      buckets: days.map((k) => ({ key: k, label: String(Number(k.slice(8))), start: k, end: k })),
    }
  }
  const year = d.getFullYear()
  const months = Array.from({ length: 12 }, (_, m) => new Date(year, m, 1))
  return {
    kind, start: `${year}-01-01`, end: `${year}-12-31`, label: String(year),
    buckets: months.map((m) => ({
      key: format(m, 'yyyy-MM'), label: format(m, 'LLLLL', { locale: de }),
      start: toKey(m), end: toKey(endOfMonth(m)),
    })),
  }
}

/** Same kind, one period earlier (−1) or later (+1). */
export function shiftPeriod(p: Period, dir: 1 | -1): Period {
  if (p.kind === 'week') return periodOf('week', shiftKey(p.start, 7 * dir))
  if (p.kind === 'month') {
    const d = fromKey(p.start)
    return periodOf('month', toKey(new Date(d.getFullYear(), d.getMonth() + dir, 1)))
  }
  return periodOf('year', `${Number(p.start.slice(0, 4)) + dir}-01-01`)
}

const inRange = (day: string | undefined, start: string, end: string) => !!day && day >= start && day <= end

/** Days of the period that have already happened (the whole period once it is over). */
export function elapsedDays(p: Period, today = todayKey()) {
  if (today < p.start) return 0
  const last = today < p.end ? today : p.end
  return daysBetween(p.start, last) + 1
}

export interface CountRow { label: string; count: number; minutes: number }
export interface BucketValue { key: string; label: string; start: string; end: string; value: number }

export interface Stats {
  period: Period
  elapsed: number
  activities: { total: number; minutes: number; byTitle: CountRow[]; perBucket: BucketValue[] }
  todos: {
    planned: number
    plannedDone: number
    doneTotal: number
    minutes: number
    perBucket: (BucketValue & { open: number })[]
  }
  time: CountRow[]
  reading: {
    pages: number
    perBucket: BucketValue[]
    bestBucket?: BucketValue
    byBook: { title: string; author: string; pages: number }[]
    finished: { title: string; author: string; rating?: number; pages: number }[]
  }
  habits: { name: string; done: number; expected: number; target: number }[]
  mood: {
    entries: number
    average?: number
    counts: Record<MoodLevel, number>
    perBucket: (BucketValue & { entries: number })[]
  }
  abstinence: { name: string; days: number; tracked: number }[]
}

/** Everything the statistics page and the monthly report show for one period. */
export async function computeStats(p: Period): Promise<Stats> {
  const today = todayKey()
  const [activities, todos, books, readingLogs, habits, habitLogs, moods, substances, absLogs] = await Promise.all([
    db.activities.where('date').between(p.start, p.end, true, true).toArray(),
    db.todos.toArray(),
    db.books.toArray(),
    db.readingLogs.where('date').between(p.start, p.end, true, true).toArray(),
    db.habits.toArray(),
    db.habitLogs.where('date').between(p.start, p.end, true, true).toArray(),
    db.moods.where('date').between(p.start, p.end, true, true).toArray(),
    db.substances.toArray(),
    db.abstinenceLogs.where('date').between(p.start, p.end, true, true).toArray(),
  ])
  const bucketOf = (day: string) => p.buckets.findIndex((b) => day >= b.start && day <= b.end)
  const zeroBuckets = () => p.buckets.map((b) => ({ ...b, value: 0 }))

  // Activities that have happened (planned future ones don't count yet).
  const happened = activities.filter((a) => a.date <= today)
  const actBuckets = zeroBuckets()
  const byTitle = new Map<string, CountRow>()
  for (const a of happened) {
    const i = bucketOf(a.date)
    if (i >= 0) actBuckets[i].value++
    const row = byTitle.get(a.title) ?? { label: a.title, count: 0, minutes: 0 }
    row.count++
    row.minutes += a.durationMinutes ?? 0
    byTitle.set(a.title, row)
  }

  // To-dos: planned = dated within the period; done = completed for a day within it.
  const planned = todos.filter((t) => inRange(t.date, p.start, p.end))
  const doneInPeriod = todos.filter((t) => inRange(doneDay(t), p.start, p.end))
  const todoBuckets = p.buckets.map((b) => ({ ...b, value: 0, open: 0 }))
  for (const t of planned) {
    const i = bucketOf(t.date!)
    if (i < 0) continue
    if (t.done) todoBuckets[i].value++
    else todoBuckets[i].open++
  }
  // Time: activities by their duration, done to-dos without activity by their time budget.
  const timeByTitle = new Map<string, CountRow>()
  const addTime = (label: string, minutes?: number) => {
    if (!minutes) return
    const row = timeByTitle.get(label) ?? { label, count: 0, minutes: 0 }
    row.count++
    row.minutes += minutes
    timeByTitle.set(label, row)
  }
  happened.forEach((a) => addTime(a.title, a.durationMinutes))
  const todoMinutes = (t: Todo) => (t.activityId == null ? t.budgetMinutes ?? 0 : 0)
  doneInPeriod.forEach((t) => addTime(t.title, todoMinutes(t)))

  // Reading.
  const readBuckets = zeroBuckets()
  const pagesByBook = new Map<number, number>()
  for (const l of readingLogs) {
    const i = bucketOf(l.date)
    if (i >= 0) readBuckets[i].value += l.pages || 0
    pagesByBook.set(l.bookId, (pagesByBook.get(l.bookId) ?? 0) + (l.pages || 0))
  }
  const bookById = new Map(books.map((b) => [b.id!, b]))
  const allLogs = await db.readingLogs.toArray()
  const finished = books
    .filter((b) => b.status === 'finished' && inRange(b.endDate, p.start, p.end))
    .map((b) => ({ title: b.title, author: b.author, rating: b.rating, pages: bookProgress(b, allLogs.filter((l) => l.bookId === b.id)) }))
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.pages - a.pages)

  // Habits: completions against the weekly target, for the part of the period that has passed.
  const elapsed = elapsedDays(p, today)
  const habitRows = habits.map((h) => {
    const target = h.weeklyTarget || 7
    const activeFrom = h.createdAt > p.start ? h.createdAt : p.start
    const activeDays = today < activeFrom ? 0 : Math.max(0, daysBetween(activeFrom, today < p.end ? today : p.end) + 1)
    return {
      name: h.name, target,
      done: habitLogs.filter((l) => l.habitId === h.id).length,
      expected: Math.round(((target * activeDays) / 7) * 10) / 10,
    }
  })

  // Mood.
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<MoodLevel, number>
  moods.forEach((m) => counts[m.mood]++)
  const moodBuckets = p.buckets.map((b) => ({ ...b, value: 0, entries: 0 }))
  for (const m of moods) {
    const i = bucketOf(m.date)
    if (i < 0) continue
    moodBuckets[i].value += m.mood
    moodBuckets[i].entries++
  }
  moodBuckets.forEach((b) => { if (b.entries) b.value = Math.round((b.value / b.entries) * 10) / 10 })

  // Abstinence: confirmed days out of the days tracked within the period (up to yesterday, or today if confirmed).
  const abstinence = substances.map((s) => {
    const from = s.startDate > p.start ? s.startDate : p.start
    const confirmed = absLogs.filter((l) => l.substanceId === s.id && l.date >= from)
    const lastCounted = today <= p.end ? (confirmed.some((l) => l.date === today) ? today : shiftKey(today, -1)) : p.end
    const tracked = lastCounted < from ? 0 : daysBetween(from, lastCounted) + 1
    return { name: s.name, days: confirmed.filter((l) => l.date <= lastCounted).length, tracked }
  })

  const bestBucket = readBuckets.reduce<BucketValue | undefined>((best, b) => (b.value > (best?.value ?? 0) ? b : best), undefined)
  return {
    period: p,
    elapsed,
    activities: {
      total: happened.length,
      minutes: happened.reduce((s, a) => s + (a.durationMinutes ?? 0), 0),
      byTitle: [...byTitle.values()].sort((a, b) => b.count - a.count || b.minutes - a.minutes),
      perBucket: actBuckets,
    },
    todos: {
      planned: planned.length,
      plannedDone: planned.filter((t) => t.done).length,
      doneTotal: doneInPeriod.length,
      minutes: doneInPeriod.reduce((s, t) => s + todoMinutes(t), 0),
      perBucket: todoBuckets,
    },
    time: [...timeByTitle.values()].sort((a, b) => b.minutes - a.minutes),
    reading: {
      pages: readBuckets.reduce((s, b) => s + b.value, 0),
      perBucket: readBuckets,
      bestBucket,
      byBook: [...pagesByBook].map(([id, pages]) => ({ title: bookById.get(id)?.title ?? '?', author: bookById.get(id)?.author ?? '', pages }))
        .filter((b) => b.pages > 0).sort((a, b) => b.pages - a.pages),
      finished,
    },
    habits: habitRows,
    mood: {
      entries: moods.length,
      average: moods.length ? Math.round((moods.reduce((s, m) => s + m.mood, 0) / moods.length) * 10) / 10 : undefined,
      counts,
      perBucket: moodBuckets,
    },
    abstinence,
  }
}

/** Share of the habit target reached, over all habits (0–100), or undefined without habits. */
export function habitRate(s: Stats) {
  const expected = s.habits.reduce((sum, h) => sum + h.expected, 0)
  if (!expected) return undefined
  const done = s.habits.reduce((sum, h) => sum + Math.min(h.done, h.expected), 0)
  return Math.round((100 * done) / expected)
}
