// Song editor (iPad / laptop): the Sheet view made editable. Click the staff to add a note, click a note for its pad and
// articulation, double-click (double-tap) a note to remove it. Saves to the Mac; the old file is kept as .json.bak.

import { saveJson } from '../api'
import { audio, loadTrack, unlockAudio } from '../audio'
import { ARTS, LIBRARY, PAD_NAME, barAt, barMsOf, barStart, beatMs, chartLength, totalBars, type Art, type Chart, type Pad } from '../chart'
import { flagsOf, unflagBars } from '../flags'
import { History, addNote, changedBars, movePad, noteAt, recordBar, recordTime, removeNote, setArt, type Grid, type Hit } from '../edit'
import { SongClock } from '../clock'
import { canEdit } from '../editable'
import type { SheetView } from '../sheet'
import { bindPads, metronomeOn, musicStartMs, offsetMs, visualMs } from '../stage'
import { VideoMusic } from '../youtube'
import { SheetStrip } from '../sheetstrip'
import { ask, tell } from '../dialog'

const PADS = Object.keys(PAD_NAME) as Pad[]
const ART_NAME: Record<Art, string> = {
  open: 'Open', half: 'Half-open', foot: 'Foot', accent: 'Accent', ghost: 'Ghost', rim: 'Rim', xstick: 'Cross-stick', flam: 'Flam', bell: 'Bell', choke: 'Choke',
}
/** Letter keys for a selected note (Shift + letter: paint it onto every note clicked next). N = plain. */
const ART_KEY: Record<string, Art | null> = {
  n: null, o: 'open', h: 'half', p: 'foot', a: 'accent', g: 'ghost', r: 'rim', x: 'xstick', f: 'flam', b: 'bell', k: 'choke',
}
const GRIDS: [Grid, string][] = [[2, '1/8'], [4, '1/16'], [3, 'Triplet']]
const HINT = 'Click to add · double-click to remove · click a note for pad and articulation'
const DOUBLE_TAP_MS = 350
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const icon = (path: string) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${path}</svg>`

export function editorScreen(root: HTMLElement, chart: Chart, bar: number) {
  if (!canEdit(chart)) {
    root.innerHTML = `<div class="screen"><p class="empty">Songs are edited on an iPad or the Mac, opened from the Mac. Songs built into the app can't be edited.</p>
      <a class="btn" href="#/songs">Back to songs</a></div>`
    return () => {}
  }
  root.innerHTML = `
    <div class="screen editor sheet-mode">
      <header class="editor-head">
        <a class="icon-btn" href="#/songs" data-act="back" aria-label="Back to songs">${icon('<path d="M15 6l-6 6 6 6"/>')}</a>
        <div class="play-title"><b>${esc(chart.title)}</b><span id="status"></span></div>
        <button class="icon-btn" data-act="undo" aria-label="Undo" title="Undo (⌘Z)">${icon('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>')}</button>
        <button class="icon-btn" data-act="redo" aria-label="Redo" title="Redo (⇧⌘Z)">${icon('<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>')}</button>
        <button class="btn btn-primary" data-act="save">Save</button>
      </header>
      <section class="editor-strip" aria-label="Original sheet"></section>
      <div class="highway"></div>
      <div class="editor-video"></div>
      <div class="editor-tools">
        <button class="icon-btn" data-act="prev" aria-label="Previous bar" title="Previous bar (←)">${icon('<path d="M15 6l-6 6 6 6"/>')}</button>
        <button class="btn" data-act="play" title="Play from here (Space)"></button>
        <button class="btn" data-act="loop" title="Loop this bar (L)"></button>
        <button class="btn" data-act="record" title="Record this bar (R)"></button>
        <button class="icon-btn" data-act="next" aria-label="Next bar" title="Next bar (→)">${icon('<path d="M9 6l6 6-6 6"/>')}</button>
        <button class="btn" data-act="flag-next" hidden></button>
        <button class="btn btn-quiet" data-act="unflag" hidden>Unflag bar</button>
        <div class="segmented" role="group" aria-label="Grid">${GRIDS.map(([g, name]) => `<button data-grid="${g}">${name}</button>`).join('')}</div>
        <span class="editor-hint" id="hint">${HINT}</span>
      </div>
      <div class="editor-pads" hidden>${PADS.map((p) => `<button class="btn" data-pad="${p}">${PAD_NAME[p]}</button>`).join('')}</div>
      <div class="editor-pop" role="dialog" aria-label="Note" hidden></div>
    </div>`

  const screen = root.querySelector<HTMLElement>('.editor')!
  const $ = <T extends HTMLElement>(sel: string) => screen.querySelector<T>(sel)!
  const pop = $('.editor-pop')
  const hist = new History(chart)
  const beat = beatMs(chart.bpm)
  let grid: Grid = 4
  let sheet: SheetView | undefined
  let selected: { time: number; pad: Pad } | undefined
  let brush: Art | null | undefined // undefined: off; null: paint "plain"
  let lastTap = { key: '', at: 0 }
  let current = bar // the bar being worked on (Tasks 9–10)
  let gone = false
  const clock = new SongClock(chart.bpm)
  const yt = chart.audio ? undefined : chart.youtube
  const video = yt ? new VideoMusic($('.editor-video'), yt.id) : undefined
  const strip = new SheetStrip($('.editor-strip'), chart.id)
  void strip.load().then(() => !gone && strip.follow(current))
  if (chart.audio) void loadTrack(chart.audio).then((b) => !gone && clock.setTrack(b, musicStartMs(chart)))
  let loop: [number, number] | undefined // chart ms: loop start, loop end
  const NONE: never[] = [] // no judgments in the editor; one array, so the sheet doesn't recolour every frame
  let raf = 0

  /** Starts a bar before `bar` so the metronome counts in. */
  function play(fromBar: number, loopIt: boolean) {
    const c = hist.now
    loop = loopIt ? [barStart(c, fromBar), barStart(c, fromBar + 1)] : undefined
    video?.unlock()
    void unlockAudio().then(() => {
      if (gone) return
      clock.startFrom(Math.max(0, barStart(c, fromBar) - barMsOf(c)))
      showTools()
    })
  }

  function stop() {
    clock.pause()
    loop = undefined
    showTools()
  }

  /** Record bar: the pass being played, the last full one, passes done. */
  let rec: { bar: number; grid: Grid; pass: Hit[]; full?: Hit[]; passes: number } | undefined
  let mac = false
  const PASSES = 4

  function record() {
    if (clock.running) stop()
    rec = { bar: current, grid, pass: [], passes: 0 }
    play(current, true)
    showTools()
  }

  /** The loop wrapped: the pass that ended is the last full one. True when recording ended. */
  function endPass() {
    if (!rec) return false
    rec.full = rec.pass
    rec.pass = []
    rec.passes++
    if (rec.passes >= PASSES) return finishRecord(), true
    showTools()
    return false
  }

  function finishRecord() {
    const r = rec
    rec = undefined
    stop()
    if (r?.full) apply(recordBar(hist.now, barStart(hist.now, r.bar), barStart(hist.now, r.bar + 1), r.full, beat / r.grid))
  }

  const unbindPads = bindPads(screen, {
    onHit: (pad, perf) => {
      if (rec && clock.running) rec.pass.push({ pad, time: recordTime(clock.at(perf), offsetMs(), clock.rate) })
    },
    active: () => !!rec,
    onEscape: () => rec && finishRecord(),
    onMac: (connected) => ((mac = connected), showTools()),
  })

  function goTo(n: number) {
    current = Math.max(1, Math.min(totalBars(hist.now) + 1, n))
    sheet?.scrollToBar(current)
    showStatus()
  }

  function showTools() {
    $('[data-act="play"]').textContent = clock.running && !loop ? 'Stop' : 'Play from here'
    $('[data-act="loop"]').textContent = clock.running && loop && !rec ? 'Stop loop' : 'Loop bar'
    $('[data-act="record"]').textContent = rec ? `Stop · pass ${Math.min(rec.passes + 1, PASSES)} of ${PASSES}` : 'Record bar'
    $('.editor-pads').hidden = !rec
    $('#hint').textContent = !rec
      ? HINT
      : `${mac ? 'Play the bar on the kit' : 'Tap the pads or use the keys (A S D F J K L Space)'} · Stop keeps the last full pass`
  }

  function frame() {
    raf = requestAnimationFrame(frame)
    const t = clock.at()
    video?.follow(clock.running ? (t - musicStartMs(chart)) / 1000 : null, clock.rate)
    if (!clock.running) return
    if (loop && t >= loop[1]) {
      if (endPass()) return
      return clock.startFrom(loop[0] - barMsOf(hist.now)) // one bar of count-in every pass
    }
    if (!loop && t > chartLength(hist.now) + 1500) return stop()
    clock.tickMetronome(t, loop ? loop[1] : Infinity, metronomeOn())
    sheet?.draw(t + visualMs(), hist.now.notes, NONE)
  }
  raf = requestAnimationFrame(frame)

  const keyOf = (n: { time: number; pad: Pad }) => `${n.time}|${n.pad}`
  const selectedNote = () => selected && hist.now.notes.find((n) => n.time === selected!.time && n.pad === selected!.pad)

  void import('../sheet').then(async (m) => {
    await m.sheetReady()
    if (gone) return
    sheet = new m.SheetView($('.highway'), hist.now, { edit: true })
    sheet.refresh()
    sheet.scrollToBar(bar)
  })

  function apply(c: Chart) {
    hist.push(c)
    redraw()
  }

  function redraw() {
    sheet?.setChart(hist.now)
    if (!selectedNote()) selected = undefined
    sheet?.select(selected && keyOf(selected))
    showPop()
    showStatus()
  }

  function select(n?: { time: number; pad: Pad }) {
    selected = n && { time: n.time, pad: n.pad }
    if (n) current = barAt(hist.now, n.time)
    sheet?.select(selected && keyOf(selected))
    showPop()
    showStatus()
  }

  function showStatus() {
    const edits = hist.dirty ? `${hist.edits} change${hist.edits === 1 ? '' : 's'}` : hist.edits ? 'Saved' : 'No changes'
    const paint = brush === undefined ? '' : ` · Painting ${brush ? ART_NAME[brush].toLowerCase() : 'plain'} (Esc stops)`
    $('#status').textContent = `Bar ${current} · ${edits}${paint}`
    screen.querySelectorAll<HTMLElement>('[data-grid]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.grid) === grid)))
    const flagged = flagsOf(chart.id)
    $('[data-act="flag-next"]').hidden = !flagged.length
    $('[data-act="flag-next"]').textContent = `Next flag · ${flagged.length}`
    $('[data-act="unflag"]').hidden = !flagged.includes(current)
    strip.follow(current)
  }

  function showPop() {
    const n = selectedNote()
    const r = n && sheet?.headRect(keyOf(n))
    pop.hidden = !r
    if (!n || !r) return
    pop.innerHTML = `
      <div class="pop-row" role="group" aria-label="Pad">${PADS.map((p) => `<button data-pad-to="${p}" aria-pressed="${p === n.pad}">${PAD_NAME[p]}</button>`).join('')}</div>
      <div class="pop-row" role="group" aria-label="Articulation">
        <button data-art="" aria-pressed="${!n.art}">Plain</button>${ARTS[n.pad].map((a) => `<button data-art="${a}" aria-pressed="${n.art === a}">${ART_NAME[a]}</button>`).join('')}</div>
      <button class="btn btn-quiet" data-act="delete">Delete note</button>`
    const box = screen.getBoundingClientRect()
    pop.style.left = `${Math.max(8, Math.min(r.left - box.left - 20, box.width - pop.offsetWidth - 8))}px`
    pop.style.top = `${r.bottom - box.top + 10}px`
  }

  let saving = false
  async function save() {
    if (saving || !hist.dirty) return
    saving = true
    try {
      const before = LIBRARY.find((c) => c.id === chart.id) ?? chart
      const after: Chart = { ...hist.now, edited: true }
      if (!(await saveJson(`songs/${encodeURIComponent(after.id)}`, after)))
        return void tell("The Mac couldn't save the song. Check that the Mac app is running, then save again.")
      const i = LIBRARY.findIndex((c) => c.id === after.id)
      if (i >= 0) LIBRARY[i] = after
      hist.markSaved()
      onSaved(before, after)
      showStatus()
    } finally {
      saving = false
    }
  }

  /** A flagged bar that was changed is fixed: its flag goes. */
  function onSaved(before: Chart, after: Chart) {
    unflagBars(chart.id, changedBars(before, after))
  }

  const sheetArea = $('.highway')
  sheetArea.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && sheet) sheet.showHover(sheet.keyAt(e.target as Element) ? undefined : sheet.slotAtClient(e.clientX, e.clientY, grid))
  })
  sheetArea.addEventListener('pointerleave', () => sheet?.showHover())
  sheetArea.addEventListener('click', (e) => {
    if (!sheet || rec) return
    const hit = sheet.keyAt(e.target as Element)
    const s = hit ? undefined : sheet.slotAtClient(e.clientX, e.clientY, grid)
    let n: { time: number; pad: Pad } | undefined
    if (hit) {
      const [t, p] = hit.split('|')
      n = { time: Number(t), pad: p as Pad }
    } else if (s) n = noteAt(hist.now, s.time, s.pad, beat / grid / 2)
    if (n) {
      const key = keyOf(n)
      if (lastTap.key === key && e.timeStamp - lastTap.at < DOUBLE_TAP_MS) {
        lastTap = { key: '', at: 0 }
        selected = undefined
        return apply(removeNote(hist.now, n.time, n.pad))
      }
      lastTap = { key, at: e.timeStamp }
      if (brush !== undefined) return apply(setArt(hist.now, n.time, n.pad, brush ?? undefined))
      return select(n)
    }
    if (!s) return select(undefined)
    current = barAt(hist.now, s.time)
    selected = undefined
    apply(addNote(hist.now, s.time, s.pad, brush ?? undefined))
  })

  screen.addEventListener('click', (e) => {
    const el = e.target as HTMLElement
    const g = el.closest<HTMLElement>('[data-grid]')?.dataset.grid
    if (g) return rec ? undefined : (grid = Number(g) as Grid), showStatus()
    const n = selectedNote()
    const to = el.closest<HTMLElement>('[data-pad-to]')?.dataset.padTo as Pad | undefined
    if (to && n) return (selected = { time: n.time, pad: to }), apply(movePad(hist.now, n.time, n.pad, to))
    const art = el.closest<HTMLElement>('[data-art]')?.dataset.art
    if (art !== undefined && n) return apply(setArt(hist.now, n.time, n.pad, (art || undefined) as Art | undefined))
    const act = el.closest<HTMLElement>('[data-act]')?.dataset.act
    if (act === 'record') return rec ? finishRecord() : record()
    if (rec && (act === 'play' || act === 'loop')) return finishRecord()
    if (act === 'play') return clock.running && !loop ? stop() : play(current, false)
    if (act === 'loop') return clock.running && loop ? stop() : play(current, true)
    if (rec && (act === 'prev' || act === 'next' || act === 'flag-next' || act === 'unflag')) return
    if (act === 'prev') return goTo(current - 1)
    if (act === 'next') return goTo(current + 1)
    if (act === 'flag-next') {
      const flagged = flagsOf(chart.id)
      return goTo(flagged.find((b) => b > current) ?? flagged[0])
    }
    if (act === 'unflag') {
      unflagBars(chart.id, [current])
      return showStatus()
    }
    if (act === 'delete' && n) (selected = undefined), apply(removeNote(hist.now, n.time, n.pad))
    else if (act === 'undo') hist.undo() && redraw()
    else if (act === 'redo') hist.redo() && redraw()
    else if (act === 'save') void save()
    else if (act === 'back' && hist.dirty) {
      e.preventDefault()
      void ask('Discard your changes to this song?', 'Discard', 'Keep editing').then((yes) => yes && (location.hash = '#/songs'))
    }
  })

  const onKey = (e: KeyboardEvent) => {
    const cmd = e.metaKey || e.ctrlKey
    const k = e.key.toLowerCase()
    if (cmd && k === 'z') return e.preventDefault(), (e.shiftKey ? hist.redo() : hist.undo()) && redraw()
    if (cmd && k === 's') return e.preventDefault(), void save()
    if (cmd || e.altKey) return
    if (rec && k === 'r' && !e.shiftKey) return e.repeat ? undefined : finishRecord() // R is not a pad key (KEYS in stage.ts)
    if (rec) return // the keys play pads while recording (bindPads); Esc stops
    if (e.key === 'Escape') return (brush = undefined), select(undefined)
    if (e.key === 'ArrowLeft') return e.preventDefault(), goTo(current - 1)
    if (e.key === 'ArrowRight') return e.preventDefault(), goTo(current + 1)
    if (e.key === ' ') return e.preventDefault(), e.repeat ? undefined : clock.running && !loop ? stop() : play(current, false)
    if (k === 'l' && !e.shiftKey) return e.repeat ? undefined : clock.running && loop ? stop() : play(current, true)
    if (k === 'r' && !e.shiftKey && !selectedNote()) return e.repeat ? undefined : record()
    const n = selectedNote()
    if (n && (e.key === 'Delete' || e.key === 'Backspace')) return e.preventDefault(), (selected = undefined), apply(removeNote(hist.now, n.time, n.pad))
    if (!(k in ART_KEY)) return
    if (e.shiftKey) return (brush = ART_KEY[k]), showStatus()
    if (n) apply(setArt(hist.now, n.time, n.pad, ART_KEY[k] ?? undefined))
  }
  addEventListener('keydown', onKey)
  const onResize = () => (sheet?.refresh(), strip.layout(), showPop())
  addEventListener('resize', onResize)

  showStatus()
  showTools()
  return () => {
    gone = true
    rec = undefined
    cancelAnimationFrame(raf)
    clock.stopTrack()
    video?.destroy()
    if (!clock.running) void audio().resume()
    removeEventListener('keydown', onKey)
    unbindPads()
    removeEventListener('resize', onResize)
    sheet?.destroy()
    strip.destroy()
  }
}
