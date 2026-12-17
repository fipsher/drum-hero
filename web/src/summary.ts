// Turns a finished run into the numbers the Results screen shows. Pure, so it is tested.

import { barAt, totalBars, type Chart, type Pad } from './chart'
import type { Judge } from './judge'

export type PadStat = { pad: Pad; notes: number; hits: number; misses: number; avgOffset?: number }

export type Summary = {
  accuracy: number
  score: number
  maxCombo: number
  perfect: number
  good: number
  miss: number
  avgOffset?: number
  /** Hits per 10 ms bin, from −60 to +60 ms (12 bins). */
  bins: number[]
  pads: PadStat[]
  /** The 4-bar section with the most misses, if any note was missed. */
  weakest?: { from: number; to: number; misses: number }
}

export const SECTION_BARS = 4
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : undefined)

export function summarize(chart: Chart, judge: Judge): Summary {
  const bins = new Array(12).fill(0)
  const offsets: number[] = []
  const byPad = new Map<Pad, { notes: number; misses: number; offsets: number[] }>()
  const missesBySection = new Map<number, number>()

  judge.notes.forEach((n, i) => {
    const r = judge.results[i]
    if (!r) return // not reached: the song was ended early
    const p = byPad.get(n.pad) ?? { notes: 0, misses: 0, offsets: [] }
    byPad.set(n.pad, p)
    p.notes++
    if (r.kind === 'miss') {
      p.misses++
      const section = Math.floor((barAt(chart, n.time) - 1) / SECTION_BARS)
      missesBySection.set(section, (missesBySection.get(section) ?? 0) + 1)
    } else {
      p.offsets.push(r.offset)
      offsets.push(r.offset)
      bins[Math.min(11, Math.max(0, Math.floor((r.offset + 60) / 10)))]++
    }
  })

  let weakest: Summary['weakest']
  for (const [section, misses] of missesBySection)
    if (!weakest || misses > weakest.misses) {
      const from = section * SECTION_BARS + 1
      weakest = { from, to: Math.min(from + SECTION_BARS - 1, totalBars(chart)), misses }
    }

  return {
    accuracy: judge.accuracy,
    score: judge.score,
    maxCombo: judge.maxCombo,
    perfect: judge.perfect,
    good: judge.good,
    miss: judge.miss,
    avgOffset: avg(offsets),
    bins,
    pads: [...byPad].map(([pad, p]) => ({ pad, notes: p.notes, hits: p.offsets.length, misses: p.misses, avgOffset: avg(p.offsets) })),
    weakest,
  }
}
