// Sheet view: the chart as printed drum notation (VexFlow), several bars per line, a cursor and page that follow the song.
// Loaded on demand (stage.ts): VexFlow and its music font are only fetched when this view is picked.

import {
  Annotation, Articulation, Beam, Dot, Formatter, GhostNote, GraceNote, GraceNoteGroup, Modifier, Parenthesis, Renderer, Stave, StaveNote, Stem,
  Tuplet, Voice, type Note as VfNote,
} from 'vexflow/bravura'
import { barAt, beatMs, chartLength, PAD_NAME, type Chart, type Note, type Pad } from './chart'
import { slotAt, type BarBox, type Grid, type Slot } from './edit'
import type { Judgment } from './judge'
import { duration, keyLine, notate, writtenNote, type Event, type NotatedBar } from './notation'

const MIN_BAR_W = 250
const CLEF_W = 40
const TIME_W = 30
const LINE_H = 150
const MARGIN = 12
const TOP = 16 // room for high stems and beams on the first line

type Placed = { number: number; start: number; line: number; y: number; top: number; spacing: number; xs: number[] } // xs: x of each beat's start, then the bar end; top: y of the top staff line

export class SheetView {
  readonly el: HTMLDivElement
  private readonly page: HTMLDivElement
  private readonly cursor: HTMLDivElement
  private chart: Chart
  private bars: NotatedBar[]
  private readonly edit: boolean
  private readonly hover: HTMLDivElement
  private keyOfEl = new Map<Element, string>()
  private selected?: string
  private placed: Placed[] = []
  private heads = new Map<string, Element[]>()
  private applied = new Map<string, string>()
  private width = 0
  private line = -1
  private lastResults?: readonly (Judgment | undefined)[]
  private lastJudged = -1

  constructor(host: HTMLElement, chart: Chart, opts: { edit?: boolean } = {}) {
    this.chart = chart
    this.edit = !!opts.edit
    this.bars = this.notateAll()
    this.el = host.appendChild(document.createElement('div'))
    this.el.className = 'sheet-scroll'
    this.page = this.el.appendChild(document.createElement('div'))
    this.page.className = 'sheet-page'
    this.cursor = document.createElement('div')
    this.cursor.className = 'sheet-cursor'
    this.hover = document.createElement('div')
    this.hover.className = 'sheet-hover'
    this.hover.hidden = true
    this.hover.appendChild(document.createElement('span'))
  }

  /** Play: from the first note's bar to the last. Edit: from bar 1 to one empty bar past the end, so notes can go anywhere. */
  private notateAll() {
    const c = this.chart
    const last = Math.max(1, barAt(c, chartLength(c)))
    const first = this.edit ? 1 : Math.max(1, barAt(c, c.notes[0]?.time ?? 0))
    return notate(c, first, this.edit ? last + 1 : Math.max(first, last))
  }

  flash(_pad: Pad) {}

  draw(t: number, notes: Note[], results: readonly (Judgment | undefined)[]) {
    this.refresh()
    if (!this.width) return
    this.color(notes, results)
    this.follow(t)
  }

  /** Draws the sheet if it isn't drawn for this width yet. */
  refresh() {
    const w = this.page.clientWidth
    if (w && Math.abs(w - this.width) > 1) this.render(w)
  }

  setChart(c: Chart) {
    const top = this.el.scrollTop
    this.chart = c
    this.bars = this.notateAll()
    this.width = 0
    this.lastResults = undefined
    this.refresh()
    this.el.scrollTop = top
  }

  destroy() {
    this.el.remove()
  }

  private boxes(): BarBox[] {
    return this.placed.map(({ number, start, top, spacing, xs }) => ({ number, start, top, spacing, xs }))
  }

  /** The grid slot under a pointer, or nothing off the staves. */
  slotAtClient(clientX: number, clientY: number, grid: Grid): Slot | undefined {
    const r = this.page.getBoundingClientRect()
    return slotAt(this.boxes(), clientX - r.left, clientY - r.top, beatMs(this.chart.bpm), grid)
  }

  /** A faded note and the pad name where a click would add one. */
  showHover(s?: Slot) {
    this.hover.hidden = !s
    if (!s) return
    this.hover.style.transform = `translate(${s.x}px, ${s.y}px)`
    this.hover.firstElementChild!.textContent = PAD_NAME[s.pad]
  }

  /** `"<time>|<pad>"` of the notehead a click landed on. */
  keyAt(target: Element | null): string | undefined {
    for (let el = target; el && el !== this.page; el = el.parentElement) {
      const key = this.keyOfEl.get(el)
      if (key) return key
    }
    return undefined
  }

  select(key?: string) {
    if (this.selected) this.heads.get(this.selected)?.forEach((el) => el.classList.remove('selected'))
    this.selected = key
    if (key) this.heads.get(key)?.forEach((el) => el.classList.add('selected'))
  }

  headRect(key: string) {
    return this.heads.get(key)?.[0]?.getBoundingClientRect()
  }

  scrollToBar(n: number) {
    const p = this.placed.find((b) => b.number === n) ?? this.placed[0]
    if (p) this.el.scrollTo({ top: Math.max(0, p.y - LINE_H * 0.15) })
  }

  private render(width: number) {
    this.width = width
    this.page.textContent = ''
    this.heads.clear()
    this.keyOfEl.clear()
    this.applied.clear()
    this.lastJudged = -1 // new noteheads: colour them again
    this.placed = []
    this.line = -1
    const perLine = Math.max(1, Math.floor((width - 2 * MARGIN - CLEF_W) / MIN_BAR_W))
    const lines = Math.ceil(this.bars.length / perLine)
    const renderer = new Renderer(this.page, Renderer.Backends.SVG)
    renderer.resize(width, lines * LINE_H + TOP + MARGIN)
    this.page.style.width = '' // resize() pins the host's width; leave it free so a narrower screen is noticed
    const ctx = renderer.getContext()

    this.bars.forEach((bar, i) => {
      const line = Math.floor(i / perLine), col = i % perLine
      const extra = CLEF_W + (i === 0 ? TIME_W : 0)
      const barW = (width - 2 * MARGIN - extra) / perLine
      const x = MARGIN + (col ? extra + col * barW : 0)
      const y = TOP + line * LINE_H
      const stave = new Stave(x, y, barW + (col ? 0 : extra))
      if (!col) stave.addClef('percussion')
      if (i === 0) stave.addTimeSignature('4/4')
      stave.setMeasure(bar.number)
      stave.setContext(ctx).draw()

      const hands = this.voice(bar, 'hands')
      const feet = this.voice(bar, 'feet')
      const voices = [hands.voice, feet.voice]
      new Formatter().joinVoices(voices).formatToStave(voices, stave)
      for (const v of voices) v.draw(ctx, stave)
      for (const b of [...hands.beams, ...feet.beams]) b.setContext(ctx).draw()
      for (const tp of [...hands.tuplets, ...feet.tuplets]) tp.setContext(ctx).draw()
      for (const [note, ev] of [...hands.written, ...feet.written])
        ev.hits.forEach((h, k) => {
          const el = note.noteHeads[k]?.getSVGElement()
          if (el) {
            const key = `${h.time}|${h.pad}`
            this.heads.set(key, [...(this.heads.get(key) ?? []), el])
            this.keyOfEl.set(el, key)
          }
        })
      const xs = hands.beatStarts.map((n) => n.getAbsoluteX())
      this.placed.push({
        number: bar.number, start: bar.start, line, y, top: stave.getYForLine(0), spacing: stave.getSpacingBetweenLines(),
        xs: [...xs, stave.getNoteEndX()],
      })
    })
    this.page.append(this.cursor, this.hover)
    if (this.selected) this.heads.get(this.selected)?.forEach((el) => el.classList.add('selected'))
  }

  /** One voice of a bar: hands stems up, kick stems down. An empty kick beat is left blank (ghost), not a rest. */
  private voice(bar: NotatedBar, part: 'hands' | 'feet') {
    const up = part === 'hands'
    const tickables: VfNote[] = []
    const beams: Beam[] = []
    const tuplets: Tuplet[] = []
    const placedNotes: [StaveNote, Event][] = []
    const beatStarts: VfNote[] = []
    for (const beat of bar.beats) {
      const events = beat[part]
      const inBeat: VfNote[] = []
      const beamable: StaveNote[] = []
      if (!up && events.every((e) => !e.hits.length)) inBeat.push(new GhostNote('q'))
      else
        for (const ev of events) {
          const [d, dots] = duration(ev.slots, beat.grid)
          const hits = [...ev.hits].sort((a, b) => keyLine(writtenNote(a.pad, a.art).key) - keyLine(writtenNote(b.pad, b.art).key))
          const written = hits.map((h) => writtenNote(h.pad, h.art))
          const note = new StaveNote({
            keys: hits.length ? written.map((w) => w.key) : [up ? 'c/5' : 'f/4'],
            duration: d + (dots ? 'd' : '') + (hits.length ? '' : 'r'),
            clef: 'percussion',
            stemDirection: up ? Stem.UP : Stem.DOWN,
          })
          if (dots) Dot.buildAndAttach([note], { all: true })
          written.forEach((w, k) => {
            if (w.ghost) note.addModifier(new Parenthesis(Modifier.Position.LEFT), k).addModifier(new Parenthesis(Modifier.Position.RIGHT), k)
            if (w.artic) note.addModifier(new Articulation(w.artic).setPosition(up ? Modifier.Position.ABOVE : Modifier.Position.BELOW), k)
            if (w.text) note.addModifier(new Annotation(w.text).setVerticalJustification(Annotation.VerticalJustify.TOP), k)
            if (w.flam) note.addModifier(new GraceNoteGroup([new GraceNote({ keys: [w.key], duration: '8', slash: true, clef: 'percussion' })]), k)
          })
          if (hits.length) placedNotes.push([note, { ...ev, hits }])
          inBeat.push(note)
          if (hits.length && d !== 'q') beamable.push(note)
        }
      beatStarts.push(inBeat[0])
      if (beat.grid === 3 && inBeat.length > 1) tuplets.push(new Tuplet(inBeat, { numNotes: 3, notesOccupied: 2, bracketed: false, location: up ? 1 : -1 }))
      if (beamable.length > 1) beams.push(new Beam(beamable))
      tickables.push(...inBeat)
    }
    const voice = new Voice({ numBeats: 4, beatValue: 4 }).setMode(Voice.Mode.SOFT).addTickables(tickables)
    return { voice, beams, tuplets, written: placedNotes, beatStarts }
  }

  /** Hit notes green, missed ones red; only redone when a judgment changes. */
  private color(notes: Note[], results: readonly (Judgment | undefined)[]) {
    let judged = 0
    for (const r of results) if (r) judged++
    if (results === this.lastResults && judged === this.lastJudged) return
    this.lastResults = results
    this.lastJudged = judged
    const want = new Map<string, string>()
    results.forEach((r, i) => r && want.set(`${notes[i].time}|${notes[i].pad}`, r.kind === 'miss' ? 'miss' : 'hit'))
    for (const [key, cls] of this.applied)
      if (want.get(key) !== cls) this.heads.get(key)?.forEach((el) => el.classList.remove(cls))
    for (const [key, cls] of want)
      if (this.applied.get(key) !== cls) this.heads.get(key)?.forEach((el) => el.classList.add(cls))
    this.applied = want
  }

  /** Moves the cursor to song time `t` and scrolls its line near the top when it changes. */
  private follow(t: number) {
    if (!this.placed.length) return
    const barMs = this.placed.length > 1 ? this.placed[1].start - this.placed[0].start : (60000 / this.chart.bpm) * 4
    const pos = Math.max(0, Math.min((t - this.placed[0].start) / barMs, this.placed.length - 0.0001))
    const bar = this.placed[Math.floor(pos)]
    const beats = (pos % 1) * 4
    const b = Math.floor(beats)
    const x = bar.xs[b] + (bar.xs[b + 1] - bar.xs[b]) * (beats - b)
    this.cursor.style.transform = `translate(${x}px, ${bar.y + 28}px)`
    if (bar.line !== this.line) {
      this.line = bar.line
      this.el.scrollTo({ top: Math.max(0, bar.y - LINE_H * 0.15), behavior: 'smooth' })
    }
  }
}

/** Waits for the music font, or the first layout would measure the fallback font. */
export async function sheetReady() {
  await document.fonts.load('30px Bravura')
}
