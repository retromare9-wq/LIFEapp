import { useState, type ReactNode } from 'react'

/** Rounds a maximum up to a clean axis value (1, 2, 5 × 10ⁿ). */
function niceMax(v: number) {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p
}

export interface Column {
  key: string
  label: string
  value: number
  /** second, stacked value on top (e.g. open to-dos) */
  value2?: number
  /** text for the readout when the column is tapped */
  detail?: string
}

/**
 * Columns over time with recessive grid, the tallest column labelled, and a readout line
 * that shows the tapped/hovered column (works with touch as well as a mouse).
 */
export function ColumnChart({ data, format = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 }), height = 140, hint, stackedLabels }: {
  data: Column[]
  format?: (v: number) => string
  height?: number
  hint?: string
  /** names of value and value2 when stacked; shown in the readout */
  stackedLabels?: [string, string]
}) {
  const [active, setActive] = useState<number>()
  const totals = data.map((d) => d.value + (d.value2 ?? 0))
  if (!totals.some((v) => v > 0)) return <div className="small muted" style={{ marginTop: 10 }}>Keine Einträge im Zeitraum.</div>
  const max = niceMax(Math.max(0, ...totals))
  const top = totals.indexOf(Math.max(...totals))
  const every = data.length > 14 ? 5 : 1
  const a = active != null ? data[active] : undefined
  const readout = a
    ? a.detail ?? (stackedLabels ? `${a.label}: ${format(a.value)} ${stackedLabels[0]}, ${format(a.value2 ?? 0)} ${stackedLabels[1]}` : `${a.label}: ${format(a.value)}`)
    : hint ?? 'Säule antippen für Details'
  return (
    <div className="colchart" onPointerLeave={() => setActive(undefined)}>
      <div className={`colchart-readout ${a ? 'on' : ''}`}>{readout}</div>
      <div className="colchart-plot" style={{ height }}>
        {[1, 0.5].map((f) => (
          <div key={f} className="colchart-grid" style={{ bottom: `${f * 100}%` }}><span>{format(max * f)}</span></div>
        ))}
        <div className="colchart-cols">
          {data.map((d, i) => {
            const h1 = (d.value / max) * 100
            const h2 = ((d.value2 ?? 0) / max) * 100
            return (
              <button key={d.key} type="button" className={`colchart-col ${active === i ? 'on' : ''}`} aria-label={a === d ? readout : `${d.label}: ${format(d.value)}`}
                onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onClick={() => setActive(i)}>
                {i === top && totals[i] > 0 && <span className="colchart-max num" style={{ bottom: `calc(${h1 + h2}% + 4px)` }}>{format(totals[i])}</span>}
                <span className="colchart-stack" style={{ height: `${h1 + h2}%` }}>
                  {h2 > 0 && <span className="colchart-bar s2" style={{ height: `${(h2 / (h1 + h2)) * 100}%` }} />}
                  {h1 > 0 && <span className={`colchart-bar ${h2 > 0 ? 'under' : ''}`} style={{ height: `${(h1 / (h1 + h2)) * 100}%` }} />}
                </span>
              </button>
            )
          })}
        </div>
      </div>
      <div className="colchart-labels">
        {data.map((d, i) => <span key={d.key}>{i % every === 0 || i === data.length - 1 ? d.label : ''}</span>)}
      </div>
    </div>
  )
}

export interface BarRow {
  label: string
  value: number
  /** text at the bar's end (defaults to the number) */
  display?: string
  /** small identity dot before the label, e.g. a mood colour */
  dot?: string
  /** marker on the bar track, e.g. a target (0–1 of the scale) */
  marker?: number
}

/** Ranked horizontal bars: label above, bar with its value at the tip. */
export function BarList({ rows, max: forcedMax, empty = 'Keine Daten im Zeitraum.' }: { rows: BarRow[]; max?: number; empty?: string }) {
  if (!rows.length) return <div className="small muted" style={{ marginTop: 8 }}>{empty}</div>
  const max = forcedMax ?? Math.max(...rows.map((r) => r.value), 1)
  return (
    <div className="barlist">
      {rows.map((r) => (
        <div key={r.label} className="barlist-row">
          <div className="barlist-label small">
            {r.dot && <span className="dot" style={{ background: r.dot, width: 8, height: 8 }} />}
            <span>{r.label}</span>
          </div>
          <div className="barlist-track">
            <div className="barlist-fill">
              <span className="barlist-bar" style={{ width: `${Math.max(r.value > 0 ? 2 : 0, Math.min(100, (100 * r.value) / max))}%` }} />
              {r.marker != null && <span className="barlist-marker" style={{ left: `${Math.min(100, r.marker * 100)}%` }} />}
            </div>
            <span className="barlist-value num small">{r.display ?? r.value}</span>
          </div>
        </div>
      ))}
    </div>
  )
}

/** Change against the previous period: arrow + signed value; colour by whether up is good. */
export function Delta({ value, unit = '', upIsGood = true }: { value: number; unit?: string; upIsGood?: boolean }) {
  if (!value) return <span className="delta muted">± 0{unit}</span>
  const good = value > 0 === upIsGood
  return (
    <span className="delta" style={{ color: good ? 'var(--delta-good)' : 'var(--delta-bad)' }}>
      {value > 0 ? '▲' : '▼'} {value > 0 ? '+' : '−'}{Math.abs(Math.round(value * 10) / 10)}{unit}
    </span>
  )
}

export function StatTile({ label, value, sub, delta }: { label: string; value: ReactNode; sub?: ReactNode; delta?: ReactNode }) {
  return (
    <div className="stat-tile">
      <div className="tiny muted">{label}</div>
      <div className="stat-value num">{value}</div>
      {(sub || delta) && <div className="tiny muted">{delta} {sub}</div>}
    </div>
  )
}

/** A chart section with a switch to see the same numbers as a table. */
export function ChartCard({ title, subtitle, table, legend, children }: {
  title: string
  subtitle?: ReactNode
  table?: { head: string[]; rows: (string | number)[][] }
  legend?: { label: string; color: string }[]
  children: ReactNode
}) {
  const [asTable, setAsTable] = useState(false)
  return (
    <section className="card chart-card">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div>
          <h3 className="chart-title">{title}</h3>
          {subtitle && <div className="tiny muted">{subtitle}</div>}
        </div>
        {table && table.rows.length > 0 && (
          <button className="chip" onClick={() => setAsTable(!asTable)}>{asTable ? 'Diagramm' : 'Tabelle'}</button>
        )}
      </div>
      {legend && !asTable && (
        <div className="chart-legend tiny">
          {legend.map((l) => <span key={l.label}><span className="legend-key" style={{ background: l.color }} />{l.label}</span>)}
        </div>
      )}
      {asTable && table ? (
        <table className="chart-table small">
          <thead><tr>{table.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j ? 'num' : ''}>{c}</td>)}</tr>)}</tbody>
        </table>
      ) : children}
    </section>
  )
}
