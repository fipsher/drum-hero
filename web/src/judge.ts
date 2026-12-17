// Hit judging and scoring. Pure: no DOM, no clock; the caller passes times in song ms.

import type { Note, Pad } from './chart'

export const PERFECT_MS = 25
export const GOOD_MS = 60

export type Kind = 'perfect' | 'good' | 'miss'

/** `offset` = hit time − note time in ms; negative means early. 0 for a miss. */
export type Judgment = { kind: Kind; index: number; pad: Pad; offset: number }

export class Judge {
  readonly results: (Judgment | undefined)[]
  perfect = 0
  good = 0
  miss = 0
  combo = 0
  maxCombo = 0
  score = 0
  private firstOpen = 0 // notes before this index are all judged

  readonly notes: Note[]
  /** Calibration: how much later than the note a hit registers on this device, in real ms. */
  offsetMs: number
  /** Playback speed (0.5 = half tempo). Song times are chart ms; windows and offsets stay in real ms. */
  rate = 1

  constructor(notes: Note[], offsetMs = 0) {
    this.notes = notes
    this.offsetMs = offsetMs
    this.results = new Array(notes.length)
  }

  /** Judges a hit at song time `t`. Returns undefined for a hit that matches no note (it does not break the combo). */
  hit(pad: Pad, t: number): Judgment | undefined {
    const at = t - this.offsetMs * this.rate
    const good = GOOD_MS * this.rate
    let best = -1
    for (let i = this.firstOpen; i < this.notes.length && this.notes[i].time <= at + good; i++) {
      const n = this.notes[i]
      if (n.pad !== pad || this.results[i] || Math.abs(at - n.time) > good) continue
      if (best < 0 || Math.abs(at - n.time) < Math.abs(at - this.notes[best].time)) best = i
    }
    if (best < 0) return undefined
    const offset = Math.round((at - this.notes[best].time) / this.rate)
    return this.record({ kind: Math.abs(offset) <= PERFECT_MS ? 'perfect' : 'good', index: best, pad, offset })
  }

  /** Marks every unjudged note whose window has closed by song time `t` as a miss. */
  expire(t: number): Judgment[] {
    const at = t - this.offsetMs * this.rate
    const missed: Judgment[] = []
    for (let i = this.firstOpen; i < this.notes.length && this.notes[i].time + GOOD_MS * this.rate < at; i++)
      if (!this.results[i]) missed.push(this.record({ kind: 'miss', index: i, pad: this.notes[i].pad, offset: 0 }))
    while (this.firstOpen < this.notes.length && this.results[this.firstOpen]) this.firstOpen++
    return missed
  }

  get judged() {
    return this.perfect + this.good + this.miss
  }

  /** Perfect counts 1, good 0.5, miss 0; over the notes judged so far. 1 before any note. */
  get accuracy() {
    return this.judged ? (this.perfect + this.good * 0.5) / this.judged : 1
  }

  /** ×1 to ×4: one step per 10 notes in a row. */
  get multiplier() {
    return Math.min(4, 1 + Math.floor(this.combo / 10))
  }

  private record(j: Judgment): Judgment {
    this.results[j.index] = j
    this[j.kind]++
    if (j.kind === 'miss') this.combo = 0
    else {
      this.score += (j.kind === 'perfect' ? 100 : 50) * this.multiplier
      this.combo++
      this.maxCombo = Math.max(this.maxCombo, this.combo)
    }
    return j
  }
}
