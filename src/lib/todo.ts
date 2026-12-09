import type { CSSProperties } from 'react'
import type { Todo, TodoKind } from '../db'
import { DONE_GREEN, colorValue } from './colors'
import { fmtDayMonth, fmtDuration, fmtShort, toKey } from './date'

export const KIND_LABEL: Record<TodoKind, string> = { todo: 'To-Do', appointment: 'Termin', event: 'Event' }
export const KIND_MARK: Record<TodoKind, string> = { todo: '', appointment: '◆ ', event: '▰ ' }

/** Day a completed to-do counts for (older entries: the day it was ticked off). */
export const doneDay = (t: Todo) => (t.done ? t.doneDate ?? (t.doneAt ? toKey(new Date(t.doneAt)) : undefined) : undefined)

export const lastDay = (t: Todo) => (t.kind === 'event' && t.endDate && t.date && t.endDate > t.date ? t.endDate : t.date)

/**
 * Whether a to-do shows up in the calendar on `day`. A completed plain to-do sits on the day it was
 * marked done for; appointments and events stay on their dates (multi-day events on every day of their span).
 */
export function coversDay(t: Todo, day: string) {
  const done = doneDay(t)
  if (t.kind === 'todo' && done) return done === day
  return !!t.date && t.date <= day && lastDay(t)! >= day
}

/**
 * Done to-dos that became activities turn green; appointments and events keep their own colour;
 * other done to-dos are struck through.
 */
const turnsGreen = (t: Todo) => t.kind === 'todo' && t.logAsActivity

export function doneStyle(t: Todo): { className: string; style: CSSProperties } {
  if (!t.done || t.kind !== 'todo') return { className: '', style: {} }
  if (!turnsGreen(t)) return { className: 'done-text', style: {} }
  return { className: '', style: { color: DONE_GREEN } }
}

/** Done appointments and events keep their colour, so they get a check mark instead. */
export const doneMark = (t: Todo) => (t.done && t.kind !== 'todo' ? ' ✓' : '')

export const todoColor = (t: Todo) => (t.done && turnsGreen(t) ? DONE_GREEN : colorValue(t.color))

/** Sum of time budgets plus the number of to-dos without one (events are not counted as missing). */
export function budgetSummary(todos: Todo[]) {
  const minutes = todos.reduce((s, t) => s + (t.budgetMinutes ?? 0), 0)
  const withoutBudget = todos.filter((t) => !t.budgetMinutes && t.kind !== 'event').length
  return { minutes, withoutBudget }
}

/** "27.10.26, 10:00–11:30" / "27.10.–30.10.26" / "Budget 30 min" */
export function todoWhen(t: Todo) {
  const parts: string[] = []
  if (t.date) {
    const end = lastDay(t)
    if (end && end !== t.date) {
      parts.push(`${fmtDayMonth(t.date)}${t.time ? ` ${t.time}` : ''} – ${fmtShort(end)}${t.timeTo ? ` ${t.timeTo}` : ''}`)
    } else {
      parts.push(`${fmtShort(t.date)}${t.time ? `, ${t.time}` : ''}${t.timeTo ? `–${t.timeTo}` : ''}`)
    }
  }
  if (t.budgetMinutes) parts.push(`⏱ ${fmtDuration(t.budgetMinutes)}`)
  return parts.join(' · ')
}

/** Time label inside a day column for `day`. */
export function timeOnDay(t: Todo, day: string) {
  // A to-do completed on another day than planned: its planned time says nothing about that day.
  if (t.kind === 'todo' && doneDay(t) && doneDay(t) !== t.date) return undefined
  const end = lastDay(t)
  if (end && end !== t.date) {
    if (day === t.date) return t.time ? `ab ${t.time}` : undefined
    if (day === end) return t.timeTo ? `bis ${t.timeTo}` : undefined
    return undefined
  }
  if (t.time && t.timeTo) return `${t.time}–${t.timeTo}`
  return t.time
}
