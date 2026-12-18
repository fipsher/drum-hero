// The playing surface shared by Play and Practice: canvas highway, pad tiles, input, and device settings.

import { LANES, PAD_COLOR, PAD_NAME, beatMs, noteLook, type Chart, type Note, type Pad } from './chart'
import { padIcon } from './icons'
import type { Judgment } from './judge'
import { getJson, putJson } from './api'
import { isKitConnected, kitLatency, onKitHit, onKitStatus } from './kit'
import { TabView } from './tabs'
import type { SheetView } from './sheet'

const LOOKAHEAD_MS = 1800 // chart ms a note takes to fall from the top to the hit line
const KEYS: Record<string, Pad> = { a: 'hh', s: 'crash', d: 'snare', f: 't1', j: 't2', k: 't3', l: 'ride', ' ': 'kick' }
const KEY_OF = Object.fromEntries(Object.entries(KEYS).map(([k, p]) => [p, k === ' ' ? 'Space' : k.toUpperCase()]))
const JUDGE_COLOR = { perfect: '#7BE0A4', good: '#8FB8FF', miss: '#FF8A8A' }

// shortcut: offset and metronome per device in localStorage; move to backend storage with the Calibration/Setup screens.
export const offsetMs = () => Number(localStorage.getItem('dh.offsetMs')) || 0
export const setOffsetMs = (ms: number) => localStorage.setItem('dh.offsetMs', String(ms))
/** Screen delay (ms): notes are drawn this much ahead so they reach the line when they sound. Set by Calibration. */
export const visualMs = () => Number(localStorage.getItem('dh.visualMs')) || 0
export const setVisualMs = (ms: number) => localStorage.setItem('dh.visualMs', String(ms))
// Practice progress: localStorage for standalone mode, mirrored to the Mac's storage (`progress` doc) when connected.
type Progress = { best: Record<string, number>; last?: string }
export const bestRate = (id: string) => Number(localStorage.getItem(`dh.best.${id}`)) || 0
export const lastPractised = () => localStorage.getItem('dh.lastPractice') ?? undefined
export function setBestRate(id: string, rate: number) {
  localStorage.setItem(`dh.best.${id}`, String(rate))
  putJson('docs/progress', localProgress())
}
export function setLastPractised(id: string) {
  if (lastPractised() === id) return
  localStorage.setItem('dh.lastPractice', id)
  putJson('docs/progress', localProgress())
}
function localProgress(): Progress {
  const best: Record<string, number> = {}
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!
    if (key.startsWith('dh.best.')) best[key.slice(8)] = bestRate(key.slice(8))
  }
  return { best, last: lastPractised() }
}
/** Merges the Mac's copy in (best of both) and sends back anything only this device had. */
// Per-song music offset (ms, + = music later): lines the audio file up with the chart. A property of the files, not the device, so it lives on the Mac.
let songOffsets: Record<string, number> = {}
export const musicStartMs = (c: Chart) => ((c.audio ? c.audioStartMs : c.youtube?.startMs) ?? 0) + (songOffsets[c.id] ?? 0)
export const musicOffsetMs = (id: string) => songOffsets[id] ?? 0
export function setMusicOffsetMs(id: string, ms: number) {
  songOffsets = { ...songOffsets, [id]: ms }
  putJson('docs/song-offsets', songOffsets)
}
export async function loadSongOffsets() {
  const r = await getJson<Record<string, unknown>>('docs/song-offsets')
  if (r && typeof r === 'object') songOffsets = Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === 'number')) as Record<string, number>
}

export async function syncProgress() {
  const remote = await getJson<Progress>('docs/progress')
  if (!remote) return putJson('docs/progress', localProgress())
  for (const [id, rate] of Object.entries(remote.best ?? {}))
    if (typeof rate === 'number' && rate > bestRate(id)) localStorage.setItem(`dh.best.${id}`, String(rate))
  if (remote.last && !lastPractised()) localStorage.setItem('dh.lastPractice', remote.last)
  const merged = localProgress()
  if (JSON.stringify(merged) !== JSON.stringify(remote)) putJson('docs/progress', merged)
}

/** Kit hits are judged at their Mac time but arrive later over Wi-Fi: wait this long (ms) past a note's
 *  window before calling it missed, or a late-but-good hit on a slow hop would land on an expired note. Taps: no wait. */
export const lateGraceMs = () => (isKitConnected() ? 100 : 0)

/** "Wi-Fi 14 ms ±3" once the round trip to the Mac is measured. */
export const latencyText = () => {
  const l = kitLatency()
  return l ? `Wi-Fi ${l.rtt} ms ±${l.jitter}` : ''
}
export const metronomeOn = () => localStorage.getItem('dh.metronome') !== 'off'
export const toggleMetronome = () => localStorage.setItem('dh.metronome', metronomeOn() ? 'off' : 'on')

/** Play/Practice view per device: falling notes (vertical), a drum-tab grid (horizontal) or printed notation (sheet). */
export type View = 'highway' | 'tabs' | 'sheet'
export const VIEWS: View[] = ['highway', 'tabs', 'sheet']
export const VIEW_NAME: Record<View, string> = { highway: 'Vertical', tabs: 'Horizontal', sheet: 'Sheet' }
export const viewMode = (): View => {
  const v = localStorage.getItem('dh.view') as View
  return VIEWS.includes(v) ? v : 'highway'
}
export const setViewMode = (v: View) => localStorage.setItem('dh.view', v)
const VIEW_ICON: Record<View, string> = {
  highway: '<path d="M6 3v18M12 3v18M18 3v18"/><path d="M4 16h4M10 9h4M16 13h4"/>',
  tabs: '<path d="M3 6h18M3 12h18M3 18h18"/><path d="M8 4v4M15 10v4M11 16v4"/>',
  sheet: '<path d="M3 5h18M3 9h18M3 13h18M3 17h18"/><circle cx="9" cy="17" r="2" fill="currentColor"/><path d="M11 17V5"/>',
}
/** Header button that cycles the views; Stage keeps its icon current. */
export const viewButtonHtml = () => '<button class="icon-btn" data-act="view"></button>'

export const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n)}`
export const pct = (x: number) => `${(x * 100).toFixed(1)}%`

/** Highway (canvas + badge), pad tiles and kick strip. */
export const stageHtml = () => `
  <div class="highway"><canvas></canvas><div class="badge" hidden></div><p class="rotate-hint">Turn the phone sideways for the full tab view</p></div>
  <div class="pads"><div class="tiles">${LANES.map(
    (p) => `<button class="tile" data-pad="${p}" style="color:${PAD_COLOR[p]}" aria-label="${PAD_NAME[p]}">${padIcon(p, 22)}<kbd>${KEY_OF[p]}</kbd></button>`,
  ).join('')}</div>
  <button class="kick-strip" data-pad="kick" aria-label="Kick">${padIcon('kick', 16)}Kick<kbd>Space</kbd></button></div>`

/** Text and color for a judgment. */
export function showJudgment(el: HTMLElement, j: Judgment) {
  const ms = j.kind === 'miss' ? '' : ` <small>${signed(j.offset)} ms</small>`
  el.innerHTML = `${j.kind[0].toUpperCase()}${j.kind.slice(1)}${ms}`
  el.style.color = JUDGE_COLOR[j.kind]
}

export class Highway {
  private readonly canvas: HTMLCanvasElement
  private readonly g: CanvasRenderingContext2D
  private readonly beat: number
  private readonly flashUntil: Partial<Record<Pad, number>> = {}

  constructor(canvas: HTMLCanvasElement, bpm: number) {
    this.canvas = canvas
    this.g = canvas.getContext('2d')!
    this.beat = beatMs(bpm)
  }

  flash(pad: Pad) {
    this.flashUntil[pad] = performance.now() + 110
  }

  /** Draws song time `t`. Hit notes disappear, missed ones fade. `endMs` draws a loop-end line. */
  draw(t: number, notes: Note[], results: readonly (Judgment | undefined)[], endMs?: number) {
    const { canvas, g } = this
    const now = performance.now()
    const dpr = devicePixelRatio
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    const laneW = w / LANES.length
    const hitY = h - 24
    const yOf = (ms: number) => hitY - ((ms - t) / LOOKAHEAD_MS) * hitY

    LANES.forEach((_, i) => {
      g.fillStyle = i % 2 ? '#14161C' : '#121419'
      g.fillRect(i * laneW, 0, laneW, h)
    })
    for (let k = Math.max(0, Math.floor(t / this.beat)); k * this.beat < t + LOOKAHEAD_MS; k++) {
      g.fillStyle = k % 4 === 0 ? '#2E323C' : '#1F222A'
      g.fillRect(0, Math.round(yOf(k * this.beat)), w, 1)
    }
    if (endMs !== undefined && endMs < t + LOOKAHEAD_MS) {
      g.fillStyle = '#4F8BF5'
      g.fillRect(0, Math.round(yOf(endMs)) - 1, w, 2)
    }

    const visible: { n: Note; faded: boolean }[] = []
    notes.forEach((n, i) => {
      const r = results[i]
      if (n.time > t - 300 && n.time < t + LOOKAHEAD_MS && (!r || r.kind === 'miss')) visible.push({ n, faded: !!r })
    })
    for (const { n, faded } of visible) {
      if (n.pad !== 'kick') continue // kicks first: full-width bars behind the other notes
      const look = noteLook(n.art)
      g.globalAlpha = (faded ? 0.3 : 0.9) * look.alpha
      g.fillStyle = PAD_COLOR.kick
      g.beginPath()
      g.roundRect(4, yOf(n.time) - 5 * look.scale, w - 8, 10 * look.scale, 5 * look.scale)
      g.fill()
    }
    const pillW = Math.min(laneW - 10, 56)
    for (const { n, faded } of visible) {
      const lane = LANES.indexOf(n.pad)
      if (lane < 0) continue
      const look = noteLook(n.art)
      const pw = pillW * look.scale, ph = 14 * look.scale
      g.globalAlpha = (faded ? 0.3 : 1) * look.alpha
      g.beginPath()
      g.roundRect(lane * laneW + (laneW - pw) / 2, yOf(n.time) - ph / 2, pw, ph, ph / 2)
      if (look.hollow) {
        g.strokeStyle = PAD_COLOR[n.pad]
        g.lineWidth = 3
        g.stroke()
      } else {
        g.fillStyle = PAD_COLOR[n.pad]
        g.fill()
      }
    }
    g.globalAlpha = 1

    const kickFlash = (this.flashUntil.kick ?? 0) > now
    g.fillStyle = kickFlash ? PAD_COLOR.kick : 'rgba(236,237,239,0.7)'
    g.fillRect(0, hitY - (kickFlash ? 2 : 1), w, kickFlash ? 4 : 2)
    LANES.forEach((p, i) => {
      g.beginPath()
      g.roundRect(i * laneW + (laneW - pillW) / 2, hitY - 5, pillW, 10, 5)
      if ((this.flashUntil[p] ?? 0) > now) {
        g.fillStyle = PAD_COLOR[p]
        g.fill()
      }
      g.strokeStyle = PAD_COLOR[p]
      g.lineWidth = 2
      g.stroke()
    })
  }
}

/** The Play/Practice surface: draws with the highway, the tab grid or the sheet, as the view setting says. */
export class Stage {
  private readonly screen: HTMLElement
  private readonly chart: Chart
  private readonly highway: Highway
  private readonly tabs: TabView
  private sheet?: SheetView // VexFlow is loaded the first time the sheet is shown
  private loadingSheet = false
  private mode!: View

  constructor(screen: HTMLElement, chart: Chart) {
    const canvas = screen.querySelector<HTMLCanvasElement>('.highway canvas')!
    this.screen = screen
    this.chart = chart
    this.highway = new Highway(canvas, chart.bpm)
    this.tabs = new TabView(canvas, chart.bpm)
    this.applyView()
  }

  /** Re-reads the view setting. */
  applyView() {
    this.mode = viewMode()
    this.screen.classList.toggle('tabs-view', this.mode === 'tabs')
    this.screen.classList.toggle('sheet-mode', this.mode === 'sheet')
    const btn = this.screen.querySelector<HTMLElement>('[data-act="view"]')
    if (btn) {
      const next = VIEWS[(VIEWS.indexOf(this.mode) + 1) % VIEWS.length]
      btn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${VIEW_ICON[this.mode]}</svg>`
      btn.setAttribute('aria-label', `View: ${VIEW_NAME[this.mode]}. Switch to ${VIEW_NAME[next]}`)
      btn.title = `${VIEW_NAME[this.mode]} view · tap for ${VIEW_NAME[next]}`
    }
    if (this.mode === 'sheet' && !this.sheet && !this.loadingSheet) {
      this.loadingSheet = true
      void import('./sheet').then(async (m) => {
        await m.sheetReady()
        if (this.screen.isConnected) this.sheet = new m.SheetView(this.screen.querySelector('.highway')!, this.chart)
      })
    }
  }

  /** Next view (header button). */
  cycle() {
    setViewMode(VIEWS[(VIEWS.indexOf(viewMode()) + 1) % VIEWS.length])
    this.applyView()
  }

  flash(pad: Pad) {
    if (this.mode === 'highway') this.highway.flash(pad)
    else if (this.mode === 'tabs') this.tabs.flash(pad)
  }

  draw(t: number, notes: Note[], results: readonly (Judgment | undefined)[], endMs?: number) {
    if (this.mode === 'highway') this.highway.draw(t, notes, results, endMs)
    else if (this.mode === 'tabs') this.tabs.draw(t, notes, results, endMs)
    else this.sheet?.draw(t, notes, results)
  }
}

type PadInput = {
  /** A pad was hit at performance time `perf`. */
  onHit: (pad: Pad, perf: number) => void
  /** Pad keys only count while this is true; otherwise keys work normally (menus). */
  active: () => boolean
  onEscape: () => void
  onMac?: (connected: boolean) => void
}

/** Wires taps, keys and kit hits. Shows key hints while no Mac is connected. Returns the cleanup. */
export function bindPads(screen: HTMLElement, input: PadInput) {
  screen.addEventListener('pointerdown', (e) => {
    const pad = (e.target as HTMLElement).closest<HTMLElement>('[data-pad]')?.dataset.pad as Pad | undefined
    if (pad) e.preventDefault(), input.onHit(pad, e.timeStamp)
  })
  const onKey = (e: KeyboardEvent) => {
    if (e.repeat || e.metaKey || e.ctrlKey) return
    if (e.key === 'Escape') return input.onEscape()
    const pad = KEYS[e.key.toLowerCase()]
    if (!pad || !input.active()) return
    e.preventDefault() // else Space would also press whichever button has focus
    input.onHit(pad, e.timeStamp)
  }
  addEventListener('keydown', onKey)
  // Kit hits arrive at their Mac time mapped to this clock (kit.ts), so Wi-Fi delay doesn't move the judgment.
  // Next: judge on the Mac itself (docs/latency.md, phase 5).
  const offHit = onKitHit((pad, at) => input.onHit(pad, at))
  const showMac = (mac: boolean) => {
    screen.classList.toggle('show-keys', !mac)
    input.onMac?.(mac)
  }
  showMac(isKitConnected())
  const offStatus = onKitStatus(showMac)
  return () => {
    removeEventListener('keydown', onKey)
    offHit()
    offStatus()
  }
}
