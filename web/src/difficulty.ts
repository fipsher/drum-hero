// 1–5 stars from the chart itself, at the song's own tempo. Pure, so it is tested.

import { beatMs, type Chart } from './chart'

export type Stars = 1 | 2 | 3 | 4 | 5

/** Score cut-offs between star levels: below 5 → 1 star, below 8 → 2, … 15 and up → 5. */
const CUTS = [5, 8, 11, 15]

/** Raw difficulty: how fast notes come, the busiest bar, how fast the feet go, and how much sits between the 8ths. */
export function difficultyScore(c: Chart) {
  const n = c.notes
  if (n.length < 2) return 0
  const seconds = (n.at(-1)!.time - n[0].time) / 1000 || 1
  const perSecond = n.length / seconds
  const kicksPerSecond = n.filter((x) => x.pad === 'kick').length / seconds

  const bar = beatMs(c.bpm) * 4
  let peak = 0 // most notes in any one bar, sliding from each note
  for (let i = 0, j = 0; i < n.length; i++) {
    while (n[j].time <= n[i].time - bar) j++
    peak = Math.max(peak, i - j + 1)
  }

  // Grid phase from the first note (imported charts need not start at 0); loose tolerance for unquantized MIDI.
  const eighth = beatMs(c.bpm) / 2
  const offGrid = n.filter((x) => {
    const r = (((x.time - n[0].time) % eighth) + eighth) % eighth
    return Math.min(r, eighth - r) > eighth / 8 // 16ths, triplets: harder to place than 8ths
  }).length / n.length

  return 0.45 * perSecond + 0.25 * (peak / (bar / 1000)) + 0.6 * kicksPerSecond + 3 * offGrid
}

const cache = new WeakMap<Chart, Stars>()

export function stars(c: Chart): Stars {
  let s = cache.get(c)
  if (!s) cache.set(c, (s = (CUTS.filter((cut) => difficultyScore(c) >= cut).length + 1) as Stars))
  return s
}

export const starText = (s: number) => '★'.repeat(s) + '☆'.repeat(5 - s)
