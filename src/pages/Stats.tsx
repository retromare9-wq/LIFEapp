import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { fmtDayMonth, fmtDuration, todayKey } from '../lib/date'
import { computeStats, habitRate, periodOf, shiftPeriod, type Period, type PeriodKind, type Stats } from '../lib/statistics'
import { TopBar, useSwipe } from '../components/ui'
import { IconChevronLeft, IconChevronRight } from '../components/Icons'
import { BarList, ChartCard, ColumnChart, Delta, StatTile } from '../components/charts'
import { MOODS, moodLabel } from '../forms/JournalForms'
import { Stars } from './Books'
import type { MoodLevel } from '../db'

const KIND_LABEL: Record<PeriodKind, string> = { week: 'Woche', month: 'Monat', year: 'Jahr' }
const PREV_LABEL: Record<PeriodKind, string> = { week: 'Vorwoche', month: 'Vormonat', year: 'Vorjahr' }
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0)
const de1 = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 })
const moodText = (avg?: number) => (avg == null ? '–' : `${de1(avg)} · ${moodLabel(Math.round(avg) as MoodLevel)}`)

function abstinenceRate(s: Stats) {
  const tracked = s.abstinence.reduce((sum, a) => sum + a.tracked, 0)
  return tracked ? pct(s.abstinence.reduce((sum, a) => sum + a.days, 0), tracked) : undefined
}

/** Label of a chart bucket for sentences: a date for days, the month name for a year. */
const bucketName = (p: Period, b: { start: string; label: string }) => (p.kind === 'year' ? b.label : fmtDayMonth(b.start))

/** The key facts of the period as short sentences (also used for sharing the report). */
export function highlights(s: Stats, prev?: Stats) {
  const p = s.period
  const lines: string[] = []
  const t = s.todos
  lines.push(`✔ ${t.doneTotal} To-Dos erledigt${prev ? ` (${PREV_LABEL[p.kind]}: ${prev.todos.doneTotal})` : ''}` +
    (t.planned ? ` – ${t.plannedDone} von ${t.planned} geplanten (${pct(t.plannedDone, t.planned)} %)` : ''))
  const topAct = s.activities.byTitle[0]
  lines.push(`🏃 ${s.activities.total} Aktivitäten${s.activities.minutes ? `, ${fmtDuration(s.activities.minutes)}` : ''}` +
    (topAct ? ` – am häufigsten: ${topAct.label} (${topAct.count}×)` : ''))
  if (s.time[0]) lines.push(`⏱ Meiste Zeit: ${s.time[0].label} (${fmtDuration(s.time[0].minutes)})`)
  const r = s.reading
  lines.push(`📖 ${r.pages} Seiten gelesen` + (r.bestBucket ? ` – stärkster ${p.kind === 'year' ? 'Monat' : 'Tag'}: ${bucketName(p, r.bestBucket)} (${r.bestBucket.value} S.)` : ''))
  if (r.finished.length) lines.push(`🏁 Beendet: ${r.finished.map((b) => `${b.title}${b.rating ? ` (${'★'.repeat(b.rating)})` : ''}`).join(', ')}`)
  const rate = habitRate(s)
  if (rate != null) {
    const best = [...s.habits].filter((h) => h.expected).sort((a, b) => b.done / b.expected - a.done / a.expected)[0]
    lines.push(`🔁 Habits: ${rate} % der Wochenziele` + (best ? ` – am stärksten: ${best.name}` : ''))
  }
  lines.push(s.mood.entries ? `🙂 Stimmung Ø ${moodText(s.mood.average)} (${s.mood.entries} Einträge)` : '🙂 Keine Stimmungseinträge')
  s.abstinence.filter((a) => a.tracked).forEach((a) => lines.push(`🚫 Frei von ${a.name}: ${a.days} von ${a.tracked} Tagen`))
  return lines
}

async function shareReport(title: string, lines: string[]) {
  const text = `${title}\n\n${lines.join('\n')}`
  if (navigator.share) {
    try { await navigator.share({ title, text }); return } catch { /* cancelled */ }
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${title.replace(/\s+/g, '-').toLowerCase()}.txt`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export default function StatsPage() {
  const [kind, setKind] = useState<PeriodKind>(() => (new URLSearchParams(location.hash.split('?')[1]).get('kind') as PeriodKind) || 'month')
  const [anchor, setAnchor] = useState(() => new URLSearchParams(location.hash.split('?')[1]).get('date') || todayKey())
  const period = periodOf(kind, anchor)
  const prevPeriod = shiftPeriod(period, -1)
  const go = (dir: 1 | -1) => setAnchor(shiftPeriod(period, dir).start)
  const swipe = useSwipe(() => go(-1), () => go(1))
  const s = useLiveQuery(() => computeStats(period), [kind, period.start])
  const prev = useLiveQuery(() => computeStats(prevPeriod), [kind, prevPeriod.start])
  const today = todayKey()
  const isCurrent = today >= period.start && today <= period.end

  const reportTitle = `${kind === 'month' ? 'Monatsbericht' : kind === 'week' ? 'Wochenrückblick' : 'Jahresrückblick'} ${period.label}`

  return (
    <div className="page" {...swipe}>
      <TopBar title="Statistik" />
      <div className="period-bar">
        <div className="segmented" role="tablist">
          {(['week', 'month', 'year'] as PeriodKind[]).map((k) => (
            <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{KIND_LABEL[k]}</button>
          ))}
        </div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <button className="icon-btn" aria-label="Vorheriger Zeitraum" onClick={() => go(-1)}><IconChevronLeft /></button>
          <div style={{ textAlign: 'center' }}>
            <strong style={{ textTransform: 'capitalize' }}>{period.label}</strong>
            {!isCurrent && <div><button className="chip" style={{ marginTop: 4 }} onClick={() => setAnchor(today)}>zum aktuellen Zeitraum</button></div>}
          </div>
          <button className="icon-btn" aria-label="Nächster Zeitraum" onClick={() => go(1)}><IconChevronRight /></button>
        </div>
      </div>

      {!s ? <div className="empty">Wird berechnet …</div> : <StatsBody s={s} prev={prev} reportTitle={reportTitle} />}
    </div>
  )
}

function StatsBody({ s, prev, reportTitle }: { s: Stats; prev?: Stats; reportTitle: string }) {
  const p = s.period
  const lines = highlights(s, prev)
  const rate = habitRate(s)
  const prevRate = prev ? habitRate(prev) : undefined
  const abst = abstinenceRate(s)
  const perDay = s.elapsed ? s.reading.pages / s.elapsed : 0
  const colLabel = (b: { start: string; label: string }) => (p.kind === 'year' ? b.label : p.kind === 'week' ? `${b.label} ${fmtDayMonth(b.start)}` : fmtDayMonth(b.start))
  const topActs = s.activities.byTitle.slice(0, 8)
  const topTime = s.time.slice(0, 8)
  const restTime = s.time.slice(8).reduce((sum, r) => sum + r.minutes, 0)

  return (
    <>
      <section className="card report-card">
        <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
          <h3 className="chart-title" style={{ textTransform: 'none' }}>{reportTitle}</h3>
          <button className="chip" onClick={() => shareReport(reportTitle, lines)}>Teilen</button>
        </div>
        <ul className="small">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
      </section>

      <div className="stat-grid">
        <StatTile label="To-Dos erledigt" value={s.todos.doneTotal}
          delta={prev && <Delta value={s.todos.doneTotal - prev.todos.doneTotal} />}
          sub={s.todos.planned ? `· ${pct(s.todos.plannedDone, s.todos.planned)} % der geplanten` : undefined} />
        <StatTile label="Aktivitäten" value={s.activities.total}
          delta={prev && <Delta value={s.activities.total - prev.activities.total} />}
          sub={s.activities.minutes ? `· ${fmtDuration(s.activities.minutes)}` : undefined} />
        <StatTile label="Gelesene Seiten" value={s.reading.pages}
          delta={prev && <Delta value={s.reading.pages - prev.reading.pages} />}
          sub={`· Ø ${de1(perDay)}/Tag`} />
        <StatTile label="Habits (Wochenziele)" value={rate == null ? '–' : `${rate} %`}
          delta={rate != null && prevRate != null ? <Delta value={rate - prevRate} unit=" %" /> : undefined} />
        <StatTile label="Stimmung Ø" value={moodText(s.mood.average)}
          delta={s.mood.average != null && prev?.mood.average != null ? <Delta value={s.mood.average - prev.mood.average} /> : undefined}
          sub={`· ${s.mood.entries} Einträge`} />
        <StatTile label="Abstinente Tage" value={abst == null ? '–' : `${abst} %`}
          sub={s.abstinence.length ? `· ${s.abstinence.map((a) => a.name).join(', ')}` : undefined} />
      </div>

      <ChartCard title="Aktivitäten" subtitle={`${s.activities.total} im Zeitraum${s.activities.minutes ? ` · ${fmtDuration(s.activities.minutes)} erfasste Dauer` : ''}`}
        table={{ head: ['Aktivität', 'Anzahl', 'Dauer'], rows: s.activities.byTitle.map((r) => [r.label, r.count, fmtDuration(r.minutes) || '–']) }}>
        <ColumnChart data={s.activities.perBucket.map((b) => ({ key: b.key, label: b.label, value: b.value, detail: `${colLabel(b)}: ${b.value} Aktivitäten` }))} />
        <div className="section-title" style={{ marginTop: 16 }}>Am häufigsten</div>
        <BarList rows={topActs.map((r) => ({ label: r.label, value: r.count, display: `${r.count}×${r.minutes ? ` · ${fmtDuration(r.minutes)}` : ''}` }))} />
      </ChartCard>

      <ChartCard title="To-Dos: geplant und erledigt"
        subtitle={s.todos.planned ? `${s.todos.plannedDone} von ${s.todos.planned} geplanten erledigt (${pct(s.todos.plannedDone, s.todos.planned)} %) · insgesamt ${s.todos.doneTotal} erledigt` : `Keine terminierten To-Dos · ${s.todos.doneTotal} erledigt`}
        legend={[{ label: 'erledigt', color: 'var(--series-1)' }, { label: 'offen', color: 'var(--series-open)' }]}
        table={{ head: ['Zeitraum', 'erledigt', 'offen'], rows: s.todos.perBucket.filter((b) => b.value || b.open).map((b) => [colLabel(b), b.value, b.open]) }}>
        <ColumnChart stackedLabels={['erledigt', 'offen']}
          data={s.todos.perBucket.map((b) => ({ key: b.key, label: b.label, value: b.value, value2: b.open, detail: `${colLabel(b)}: ${b.value} erledigt, ${b.open} offen` }))} />
      </ChartCard>

      <ChartCard title="Zeit nach Tätigkeit" subtitle="Dauer der Aktivitäten und Zeitbudgets erledigter To-Dos"
        table={{ head: ['Tätigkeit', 'Zeit'], rows: s.time.map((r) => [r.label, fmtDuration(r.minutes)]) }}>
        <BarList empty="Noch keine Zeiten erfasst. Trag bei Aktivitäten eine Dauer oder bei To-Dos ein Zeitbudget ein."
          rows={[...topTime.map((r) => ({ label: r.label, value: r.minutes, display: fmtDuration(r.minutes) })),
            ...(restTime ? [{ label: 'Weitere', value: restTime, display: fmtDuration(restTime) }] : [])]} />
      </ChartCard>

      <ChartCard title="Lesen" subtitle={`${s.reading.pages} Seiten · Ø ${de1(perDay)} pro Tag`}
        table={{ head: ['Buch', 'Seiten'], rows: s.reading.byBook.map((b) => [b.title, b.pages]) }}>
        <ColumnChart data={s.reading.perBucket.map((b) => ({ key: b.key, label: b.label, value: b.value, detail: `${colLabel(b)}: ${b.value} Seiten` }))} />
        <div className="section-title" style={{ marginTop: 16 }}>Meistgelesen im Zeitraum</div>
        <BarList rows={s.reading.byBook.slice(0, 5).map((b) => ({ label: b.title, value: b.pages, display: `${b.pages} S.` }))} />
        <div className="section-title" style={{ marginTop: 16 }}>Top-Bücher (beendet)</div>
        {s.reading.finished.length ? (
          <div className="stack" style={{ gap: 8 }}>
            {s.reading.finished.slice(0, 3).map((b, i) => (
              <div key={b.title} className="row" style={{ gap: 10 }}>
                <span className="num muted" style={{ width: 18 }}>{i + 1}.</span>
                <div className="grow"><div className="small" style={{ fontWeight: 500 }}>{b.title}</div>{b.author && <div className="tiny muted">{b.author}</div>}</div>
                {b.rating ? <Stars value={b.rating} size={14} /> : <span className="tiny muted">ohne Bewertung</span>}
              </div>
            ))}
          </div>
        ) : <div className="small muted">Kein Buch in diesem Zeitraum beendet.</div>}
      </ChartCard>

      <ChartCard title="Habits" subtitle="Erfüllt im Verhältnis zum Wochenziel (für den bereits vergangenen Teil des Zeitraums)"
        table={{ head: ['Habit', 'erfüllt', 'Ziel'], rows: s.habits.map((h) => [h.name, h.done, de1(h.expected)]) }}>
        <BarList max={100} empty="Noch keine Habits angelegt."
          rows={s.habits.map((h) => ({ label: `${h.name} · ${h.target}×/Woche`, value: h.expected ? Math.min(100, pct(h.done, h.expected)) : 0, display: `${h.done}/${de1(h.expected)} · ${h.expected ? pct(h.done, h.expected) : 0} %` }))} />
      </ChartCard>

      <ChartCard title="Stimmung" subtitle={s.mood.entries ? `Ø ${moodText(s.mood.average)} · ${s.mood.entries} Einträge (5 = super, 1 = sehr schlecht)` : 'Keine Einträge im Zeitraum'}
        table={{ head: ['Stimmung', 'Einträge'], rows: MOODS.map((m) => [m.label, s.mood.counts[m.value]]) }}>
        {s.mood.entries > 0 && (
          <ColumnChart format={de1} hint="Säule antippen: Ø-Stimmung des Tages"
            data={s.mood.perBucket.map((b) => ({ key: b.key, label: b.label, value: b.value, detail: b.entries ? `${colLabel(b)}: Ø ${moodText(b.value)} (${b.entries} Einträge)` : `${colLabel(b)}: kein Eintrag` }))} />
        )}
        <div className="section-title" style={{ marginTop: 16 }}>Verteilung</div>
        <BarList max={Math.max(1, ...MOODS.map((m) => s.mood.counts[m.value]))}
          rows={MOODS.map((m) => ({ label: m.label, value: s.mood.counts[m.value], dot: `var(--mood-${m.value})` }))} />
      </ChartCard>

      {s.abstinence.length > 0 && (
        <ChartCard title="Abstinenz" subtitle="Bestätigte Tage im Verhältnis zu den erfassten Tagen"
          table={{ head: ['Substanz', 'abstinent', 'Tage'], rows: s.abstinence.map((a) => [a.name, a.days, a.tracked]) }}>
          <BarList max={100} rows={s.abstinence.map((a) => ({ label: a.name, value: pct(a.days, a.tracked), display: `${a.days}/${a.tracked} · ${pct(a.days, a.tracked)} %` }))} />
        </ChartCard>
      )}
    </>
  )
}
