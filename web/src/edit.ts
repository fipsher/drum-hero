// Editing a chart (pure, no DOM): where a click on the staff lands, note edits, undo. Used by the editor screen.

import { ARTS, barAt, type Art, type Chart, type Note, type Pad } from './chart'

/** Steps per beat: 2 eighths, 3 eighth triplets, 4 sixteenths. */
export type Grid = 2 | 3 | 4

/** Where each pad sits on the staff, in staff spaces below the top line (the Sheet view's drum key). */
export const PAD_LINE: Record<Pad, number> = { crash: -1, hh: -0.5, ride: 0, t1: 0.5, t2: 1, snare: 1.5, t3: 2.5, kick: 3.5 }

/** The pad nearest a staff position; nothing far above or below the staff. */
export function padAtLine(line: number): Pad | undefined {
  if (line < -1.75 || line > 4.25) return undefined
  let best: Pad | undefined
  let dist = Infinity
  for (const [pad, l] of Object.entries(PAD_LINE) as [Pad, number][]) {
    const d = Math.abs(l - line)
    if (d < dist) {
      dist = d
      best = pad
    }
  }
  return best
}

/** A drawn bar: `xs` = x of beats 1–4 then the bar end, `top` = y of the top staff line. */
export type BarBox = { number: number; start: number; top: number; spacing: number; xs: number[] }
export type Slot = { time: number; pad: Pad; x: number; y: number }

/** The grid slot and pad under a point on the sheet, with where to draw it; `beat` in ms. */
export function slotAt(boxes: BarBox[], x: number, y: number, beat: number, grid: Grid): Slot | undefined {
  const box = boxes.find(
    (b) => x >= b.xs[0] - b.spacing && x < b.xs[4] && y >= b.top - 2.5 * b.spacing && y <= b.top + 6 * b.spacing,
  )
  if (!box) return undefined
  const pad = padAtLine((y - box.top) / box.spacing)
  if (!pad) return undefined
  let b = 0
  while (b < 3 && x >= box.xs[b + 1]) b++
  const w = box.xs[b + 1] - box.xs[b]
  const step = Math.max(0, Math.round(((x - box.xs[b]) / w) * grid))
  return {
    time: Math.round(box.start + (b + step / grid) * beat),
    pad,
    x: box.xs[b] + (w * step) / grid,
    y: box.top + PAD_LINE[pad] * box.spacing,
  }
}

const same = (n: Note, time: number, pad: Pad) => n.time === time && n.pad === pad
const note = (time: number, pad: Pad, art?: Art): Note => (art && ARTS[pad].includes(art) ? { time, pad, art } : { time, pad })

/** A note on `pad` within `tol` ms of `time`. */
export const noteAt = (c: Chart, time: number, pad: Pad, tol: number) =>
  c.notes.find((n) => n.pad === pad && Math.abs(n.time - time) <= tol)

export function addNote(c: Chart, time: number, pad: Pad, art?: Art): Chart {
  const n = note(time, pad, art)
  if (c.notes.some((x) => same(x, time, pad) && x.art === n.art)) return c
  const notes = [...c.notes.filter((x) => !same(x, time, pad)), n]
  return { ...c, notes: notes.sort((a, b) => a.time - b.time) }
}

export const removeNote = (c: Chart, time: number, pad: Pad): Chart =>
  c.notes.some((n) => same(n, time, pad)) ? { ...c, notes: c.notes.filter((n) => !same(n, time, pad)) } : c

/** Same time, another pad; the articulation stays if the new pad can have it. */
export function movePad(c: Chart, time: number, pad: Pad, to: Pad): Chart {
  const n = c.notes.find((x) => same(x, time, pad))
  return !n || to === pad ? c : addNote(removeNote(c, time, pad), time, to, n.art)
}

export function setArt(c: Chart, time: number, pad: Pad, art: Art | undefined): Chart {
  const n = c.notes.find((x) => same(x, time, pad))
  if (!n || note(time, pad, art).art === n.art) return c
  return { ...c, notes: c.notes.map((x) => (x === n ? note(time, pad, art) : x)) }
}

/** Bar numbers (barAt) where the two charts' notes differ. */
export function changedBars(a: Chart, b: Chart): number[] {
  const key = (n: Note) => `${n.time}|${n.pad}|${n.art ?? ''}`
  const ka = new Set(a.notes.map(key))
  const kb = new Set(b.notes.map(key))
  const bars = new Set<number>()
  for (const n of a.notes) if (!kb.has(key(n))) bars.add(barAt(a, n.time))
  for (const n of b.notes) if (!ka.has(key(n))) bars.add(barAt(b, n.time))
  return [...bars].sort((x, y) => x - y)
}

/** Every edit since the editor opened, for undo and redo; knows whether `now` is what was last saved. */
export class History {
  private past: Chart[] = []
  private future: Chart[] = []
  now: Chart
  private saved: Chart

  constructor(now: Chart) {
    this.now = now
    this.saved = now
  }

  get edits() {
    return this.past.length
  }

  get dirty() {
    return this.now !== this.saved
  }

  push(c: Chart) {
    if (c === this.now) return
    this.past.push(this.now)
    this.now = c
    this.future = []
  }

  undo() {
    const c = this.past.pop()
    if (c) {
      this.future.push(this.now)
      this.now = c
    }
    return !!c
  }

  redo() {
    const c = this.future.pop()
    if (c) {
      this.past.push(this.now)
      this.now = c
    }
    return !!c
  }

  markSaved() {
    this.saved = this.now
  }
}

export type Hit = { time: number; pad: Pad }

/** Song time of a recorded hit: the player's offset is removed the way the judge does (hit() in judge.ts). */
export function recordTime(songMs: number, offsetMs: number, rate: number): number {
  return songMs - offsetMs * rate
}

/** Replaces the notes in [start, end) with `hits` snapped to the grid (`step` ms per slot). A hit that snaps before
 *  the bar's first slot or onto `end` (the next bar) is dropped. Articulations are not recorded. */
export function recordBar(c: Chart, start: number, end: number, hits: Hit[], step: number): Chart {
  const recorded = new Map<string, Note>()
  for (const h of hits) {
    const k = Math.round((h.time - start) / step)
    const exact = start + k * step
    if (k < 0 || exact >= end - 0.5) continue
    const time = Math.round(exact)
    recorded.set(`${time}|${h.pad}`, { time, pad: h.pad })
  }
  const kept = c.notes.filter((n) => n.time < start || n.time >= end)
  return { ...c, notes: [...kept, ...recorded.values()].sort((a, b) => a.time - b.time) }
}
