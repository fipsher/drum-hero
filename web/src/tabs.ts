// Tabs view: the chart as a drum-tab grid (one row per pad) scrolling right to left past a fixed playhead.

import { PAD_COLOR, beatMs, noteLook, type Note, type Pad } from './chart'
import type { Judgment } from './judge'

/** Rows top to bottom, as in written drum tabs. */
export const TAB_ROWS: Pad[] = ['crash', 'hh', 'ride', 't1', 't2', 't3', 'snare', 'kick']
const LABEL: Record<Pad, string> = { crash: 'CR', hh: 'HH', ride: 'RD', t1: 'T1', t2: 'T2', t3: 'T3', snare: 'SD', kick: 'BD' }
const CYMBAL = new Set<Pad>(['crash', 'hh', 'ride'])
const LABEL_W = 34

/** Where the playhead sits and how fast notes travel: a fixed number of bars fits right of the playhead,
 *  so the spacing follows the beat, not the tempo. `reserveLeft` keeps the playhead right of a video. */
export function tabLayout(w: number, bpm: number, reserveLeft = 0) {
  const playX = Math.max(LABEL_W + (w - LABEL_W) * 0.22, reserveLeft + 12)
  const ahead = beatMs(bpm) * 4 * (w >= 600 ? 2 : 1.25)
  const pxPerMs = (w - playX) / ahead
  return { playX, pxPerMs, aheadMs: ahead, behindMs: (playX - LABEL_W) / pxPerMs }
}

export class TabView {
  private readonly canvas: HTMLCanvasElement
  private readonly g: CanvasRenderingContext2D
  private readonly bpm: number
  private readonly beat: number
  private readonly flashUntil: Partial<Record<Pad, number>> = {}

  constructor(canvas: HTMLCanvasElement, bpm: number) {
    this.canvas = canvas
    this.g = canvas.getContext('2d')!
    this.bpm = bpm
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
    // A YouTube player sits over the left (already played) part: keep the playhead right of it.
    const video = canvas.parentElement?.querySelector<HTMLElement>('iframe')
    const { playX, pxPerMs, aheadMs, behindMs } = tabLayout(w, this.bpm, video ? video.offsetLeft + video.offsetWidth : 0)
    const xOf = (ms: number) => playX + (ms - t) * pxPerMs
    const rowH = h / TAB_ROWS.length
    const yOf = (row: number) => row * rowH + rowH / 2

    g.fillStyle = '#121419'
    g.fillRect(0, 0, w, h)
    TAB_ROWS.forEach((p, i) => {
      if ((this.flashUntil[p] ?? 0) > now) {
        g.fillStyle = PAD_COLOR[p]
        g.globalAlpha = 0.18
        g.fillRect(LABEL_W, i * rowH, w - LABEL_W, rowH)
        g.globalAlpha = 1
      }
      g.fillStyle = '#262A33'
      g.fillRect(LABEL_W, Math.round(yOf(i)), w - LABEL_W, 1)
    })
    for (let k = Math.max(0, Math.floor((t - behindMs) / this.beat)); k * this.beat < t + aheadMs; k++) {
      const x = xOf(k * this.beat)
      if (x < LABEL_W) continue
      g.fillStyle = k % 4 === 0 ? '#4A505E' : '#1F222A'
      g.fillRect(Math.round(x), 0, k % 4 === 0 ? 2 : 1, h)
    }
    if (endMs !== undefined && endMs < t + aheadMs) {
      g.fillStyle = '#4F8BF5'
      g.fillRect(Math.round(xOf(endMs)) - 1, 0, 3, h)
    }

    const r = Math.max(3, Math.min(rowH * 0.32, 9))
    g.lineWidth = Math.max(2, r * 0.45)
    g.lineCap = 'round'
    notes.forEach((n, i) => {
      const res = results[i]
      if (n.time < t - behindMs || n.time > t + aheadMs || (res && res.kind !== 'miss')) return
      const row = TAB_ROWS.indexOf(n.pad)
      if (row < 0) return
      const x = xOf(n.time), y = yOf(row)
      if (x < LABEL_W + r) return
      const look = noteLook(n.art)
      const rr = r * look.scale
      g.globalAlpha = (res ? 0.3 : 1) * look.alpha
      g.strokeStyle = g.fillStyle = PAD_COLOR[n.pad]
      g.beginPath()
      if (look.hollow) {
        g.arc(x, y, rr, 0, Math.PI * 2) // open hi-hat: a ring
        g.stroke()
      } else if (CYMBAL.has(n.pad)) {
        g.moveTo(x - rr, y - rr), g.lineTo(x + rr, y + rr)
        g.moveTo(x + rr, y - rr), g.lineTo(x - rr, y + rr)
        g.stroke()
      } else {
        g.arc(x, y, rr, 0, Math.PI * 2)
        g.fill()
      }
    })
    g.globalAlpha = 1

    g.fillStyle = 'rgba(236,237,239,0.8)'
    g.fillRect(Math.round(playX) - 1, 0, 2, h)

    g.fillStyle = '#0E0F13'
    g.fillRect(0, 0, LABEL_W, h)
    g.font = `600 ${Math.max(9, Math.min(rowH * 0.45, 13))}px system-ui, sans-serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    TAB_ROWS.forEach((p, i) => {
      g.fillStyle = PAD_COLOR[p]
      g.fillText(LABEL[p], LABEL_W / 2, yOf(i))
    })
  }
}
