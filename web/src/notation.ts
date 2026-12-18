// Chart → written drum notation (pure, no VexFlow): notes snapped to sixteenths or eighth triplets per beat,
// split into a hands voice (stems up) and a feet voice (kick, stems down), with note and rest durations per beat.

import { LEAD_IN_BARS, barMsOf, beatMs, type Chart, type Pad } from './chart'

/** A written note: the chart notes (time + pad) that sound together in one voice. */
export type Hit = { pad: Pad; time: number }
/** One event in a voice within a beat: `slots` long on the beat's grid. Rests have no hits. */
export type Event = { slots: number; hits: Hit[] }
/** grid 4 = sixteenths, 3 = eighth triplets. */
export type Beat = { grid: 3 | 4; hands: Event[]; feet: Event[] }
export type NotatedBar = { number: number; start: number; beats: Beat[] }

const UNITS = 12 // per beat: both grids fit (16ths = 3 units, triplet 8ths = 4)

/** Bars `from`..`to` (1-based, as barAt counts them) of the chart as notation. */
export function notate(chart: Chart, from: number, to: number): NotatedBar[] {
  const beat = beatMs(chart.bpm)
  const origin = barMsOf(chart) * (from + LEAD_IN_BARS - 1)
  const nBeats = (to - from + 1) * 4
  // Each beat's hits by 1/12-beat offset; a note snapped past the last unit belongs to the next beat.
  const units: Map<number, Hit[]>[] = Array.from({ length: nBeats + 1 }, () => new Map())
  for (const n of chart.notes) {
    const u = Math.round(((n.time - origin) / beat) * UNITS)
    const b = Math.floor(u / UNITS)
    if (b < 0 || b >= nBeats) continue
    const at = units[b].get(u - b * UNITS) ?? []
    if (!at.some((h) => h.pad === n.pad)) at.push({ pad: n.pad, time: n.time })
    units[b].set(u - b * UNITS, at)
  }

  const beats: Beat[] = []
  for (let b = 0; b < nBeats; b++) {
    const offs = [...units[b].keys()]
    const cost = (step: number) => offs.reduce((s, o) => s + Math.min(o % step, step - (o % step)), 0)
    const grid: 3 | 4 = cost(4) < cost(3) ? 3 : 4 // unit step 4 = triplets; ties go to sixteenths
    const step = UNITS / grid
    const slots: Hit[][] = Array.from({ length: grid }, () => [])
    for (const [o, hits] of units[b]) {
      const s = Math.round(o / step)
      const into = s < grid ? slots[s] : (units[b + 1].get(0) ?? (units[b + 1].set(0, []), units[b + 1].get(0)!))
      for (const h of hits) if (!into.some((x) => x.pad === h.pad)) into.push(h)
    }
    beats.push({
      grid,
      hands: events(slots.map((s) => s.filter((h) => h.pad !== 'kick')), grid),
      feet: events(slots.map((s) => s.filter((h) => h.pad === 'kick')), grid),
    })
  }
  return Array.from({ length: to - from + 1 }, (_, i) => ({
    number: from + i,
    start: origin + i * barMsOf(chart),
    beats: beats.slice(i * 4, i * 4 + 4),
  }))
}

/** One voice of one beat: each note lasts until the next one; rests fill gaps, split so they start on the grid's halves. */
function events(slots: Hit[][], grid: number): Event[] {
  const out: Event[] = []
  let i = 0
  while (i < grid) {
    if (slots[i].length) {
      let j = i + 1
      while (j < grid && !slots[j].length) j++
      out.push({ slots: j - i, hits: slots[i] })
      i = j
    } else {
      let j = i + 1
      while (j < grid && !slots[j].length) j++
      for (const len of restSplit(i, j - i, grid)) out.push({ slots: len, hits: [] })
      i = j
    }
  }
  return out
}

/** Sixteenth rests: an odd start gets a single 16th first, then eighths. Triplets and whole beats stay as they are. */
function restSplit(start: number, len: number, grid: number): number[] {
  if (grid !== 4 || len === 4 || len === 1) return [len]
  if (start % 2 === 1) return [1, ...restSplit(start + 1, len - 1, grid)]
  return len === 3 ? [2, 1] : [len]
}

/** VexFlow duration for an event: `[duration, dots, inTuplet]`. */
export function duration(slots: number, grid: 3 | 4): [string, number, boolean] {
  if (grid === 4) return ([[ '16', 0], ['8', 0], ['8', 1], ['q', 0]] as const).map(([d, n]) => [d, n, false] as [string, number, boolean])[slots - 1]
  return slots === 3 ? ['q', 0, false] : [slots === 1 ? '8' : 'q', 0, true]
}
