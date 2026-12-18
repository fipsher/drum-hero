// The original drum sheet above the song in the editor: pages from the Mac (`sheets/<id>/`, protocol.md "Original sheet")
// and an optional line map, so the strip shows the staff line with the bar being edited.

import { getJson, putBlob } from './api'
import { tell } from './dialog'

/** A staff line on a sheet page: its box in page pixels and the sheet's bar numbers on it. */
export type SheetLine = { page: number; x: number; y: number; w: number; h: number; firstBar: number; lastBar: number }

/** Tallest the strip gets, in CSS px. */
export const MAX_STRIP_H = 220

const whole = (v: unknown, min: number) => typeof v === 'number' && Number.isInteger(v) && v >= min

/** The well-formed entries of a `lines.json`. */
export function parseLines(raw: unknown): SheetLine[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((l): l is SheetLine => {
    if (!l || typeof l !== 'object') return false
    const o = l as Record<string, unknown>
    return (
      whole(o.page, 1) && whole(o.x, 0) && whole(o.y, 0) && whole(o.w, 1) && whole(o.h, 1) && whole(o.firstBar, 1) && whole(o.lastBar, Number(o.firstBar))
    )
  })
}

export const lineForBar = (lines: SheetLine[], bar: number) => lines.find((l) => bar >= l.firstBar && bar <= l.lastBar)

export const pagesOf = (lines: SheetLine[]) => [...new Set(lines.map((l) => l.page))].sort((a, b) => a - b)

/** Transform that shows `line` across a strip `width` px wide (then `zoom` and `pan` on top), and the strip height. */
export function fitLine(line: { x: number; y: number; w: number; h: number }, width: number, zoom: number, pan: { x: number; y: number }) {
  const fit = width / line.w
  const scale = fit * zoom
  return { scale, x: -line.x * scale + pan.x, y: -line.y * scale + pan.y, height: Math.round(line.h * fit) }
}

/** API path (under `/api/`) of a file in a song's sheet folder. */
export const sheetPath = (id: string, file: string) => `sheets/${encodeURIComponent(id)}/${file}`

/** Any image the browser can open, as PNG (the sheet folder stores pages as page-N.png). */
export async function toPng(file: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bmp.width
  canvas.height = bmp.height
  canvas.getContext('2d')!.drawImage(bmp, 0, 0)
  bmp.close()
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('PNG encoding failed'))), 'image/png'))
}

const FREE_H = 200 // strip height without a line map
const MAX_PAGES = 30

/** The strip: shows the line holding the current bar (with a line map) or the pages to pan freely; drag to pan, pinch or ⌘-scroll to zoom. */
export class SheetStrip {
  private readonly view: HTMLElement
  private readonly inner: HTMLElement
  private lines: SheetLine[] = []
  private imgs: HTMLImageElement[] = []
  private tops = new Map<number, number>() // page → y of its top inside `inner`
  private line: SheetLine | undefined
  private zoom = 1
  private pan = { x: 0, y: 0 }
  private t = { scale: 1, x: 0, y: 0 }
  private collapsed = false
  private gone = false
  private readonly pointers = new Map<number, { x: number; y: number }>()
  private readonly host: HTMLElement
  private readonly id: string

  constructor(host: HTMLElement, songId: string) {
    this.host = host
    this.id = songId
    host.innerHTML = `
      <div class="strip-bar"><span>Original sheet</span>
        <label class="btn btn-quiet strip-add">Add sheet image<input type="file" accept="image/*" multiple hidden></label>
        <button class="btn btn-quiet" data-strip="toggle">Hide</button></div>
      <div class="strip-view"><div class="strip-pages"></div><p class="strip-empty" hidden>No sheet for this song yet. Add the sheet images to compare bar by bar.</p></div>`
    this.view = host.querySelector('.strip-view')!
    this.inner = host.querySelector('.strip-pages')!
    host.querySelector('[data-strip="toggle"]')!.addEventListener('click', () => this.toggle())
    host.querySelector<HTMLInputElement>('input[type=file]')!.addEventListener('change', (e) => void this.add(e.target as HTMLInputElement))
    this.view.addEventListener('pointerdown', this.down)
    this.view.addEventListener('pointermove', this.move)
    this.view.addEventListener('pointerup', this.up)
    this.view.addEventListener('pointercancel', this.up)
    this.view.addEventListener('wheel', this.wheel, { passive: false })
    this.view.addEventListener('gesturestart', this.gestureStart) // WebKit reports a trackpad pinch as gestures, not ctrl+wheel
    this.view.addEventListener('gesturechange', this.gestureChange)
  }

  /** Loads the line map and the page images from the Mac. */
  async load() {
    this.lines = parseLines(await getJson(sheetPath(this.id, 'lines.json')))
    const pages = this.lines.length ? pagesOf(this.lines) : Array.from({ length: MAX_PAGES }, (_, i) => i + 1)
    const imgs: HTMLImageElement[] = []
    for (const page of pages) {
      const img = await loadImage(`./api/${sheetPath(this.id, `page-${page}.png`)}?v=${Date.now()}`)
      if (this.gone) return
      if (!img) {
        if (this.lines.length) continue // a page the map names is missing: show the others
        break // pages are numbered from 1: the first missing one ends the list
      }
      img.dataset.page = String(page)
      imgs.push(img)
    }
    this.imgs = imgs
    this.inner.replaceChildren(...imgs)
    let top = 0
    this.tops.clear()
    for (const img of imgs) {
      this.tops.set(Number(img.dataset.page), top)
      top += img.naturalHeight
    }
    this.host.querySelector<HTMLElement>('.strip-add')!.hidden = this.lines.length > 0
    this.host.querySelector<HTMLElement>('.strip-empty')!.hidden = imgs.length > 0
    this.line = undefined
    this.layout()
  }

  /** Shows the line holding `bar` (keeps the current one when no line has it). A new line resets pan and zoom. */
  follow(bar: number) {
    const l = lineForBar(this.lines, bar)
    if (!l || l === this.line) return
    this.line = l
    this.zoom = 1
    this.pan = { x: 0, y: 0 }
    this.layout()
  }

  layout() {
    this.view.hidden = this.collapsed
    if (this.collapsed) return
    if (!this.imgs.length) {
      this.view.style.height = ''
      return
    }
    this.t = this.place()
    this.inner.style.transform = `translate(${this.t.x}px, ${this.t.y}px) scale(${this.t.scale})`
  }

  destroy() {
    this.gone = true
    this.host.replaceChildren()
  }

  /** Where the pages go for the current line (or free mode), with zoom and pan; also sets the strip height. */
  private place() {
    const width = this.view.clientWidth || 1
    const line = this.line ?? (this.lines.length ? this.lines[0] : undefined)
    if (line && this.tops.has(line.page)) {
      const f = fitLine({ ...line, y: this.tops.get(line.page)! + line.y }, width, this.zoom, this.pan)
      this.view.style.height = `${Math.min(MAX_STRIP_H, f.height)}px`
      return { scale: f.scale, x: f.x, y: f.y }
    }
    const widest = Math.max(...this.imgs.map((i) => i.naturalWidth))
    this.view.style.height = `${FREE_H}px`
    const scale = (width / widest) * this.zoom
    return { scale, x: this.pan.x, y: this.pan.y }
  }

  /** Zooms by `k` around the strip point (mx, my), keeping what is under it in place. */
  private zoomAt(mx: number, my: number, k: number) {
    const px = (mx - this.t.x) / this.t.scale
    const py = (my - this.t.y) / this.t.scale
    this.zoom = Math.max(0.5, Math.min(5, this.zoom * k))
    this.pan = { x: 0, y: 0 }
    const base = this.place()
    this.pan = { x: mx - px * base.scale - base.x, y: my - py * base.scale - base.y }
    this.layout()
  }

  private toggle() {
    this.collapsed = !this.collapsed
    this.host.querySelector('[data-strip="toggle"]')!.textContent = this.collapsed ? 'Show' : 'Hide'
    this.layout()
  }

  private async add(input: HTMLInputElement) {
    const files = [...(input.files ?? [])]
    input.value = ''
    let next = this.imgs.length + 1
    for (const f of files) {
      const ok = await toPng(f).then((png) => putBlob(sheetPath(this.id, `page-${next}.png`), png)).catch(() => false)
      if (!ok) return void tell(`The Mac couldn't save ${f.name}. Images up to 10 MB work; check that the Mac app is running.`)
      next++
    }
    if (!this.gone) await this.load()
  }

  private readonly down = (e: PointerEvent) => {
    this.view.setPointerCapture(e.pointerId)
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }

  private readonly move = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId)
    if (!p) return
    const box = this.view.getBoundingClientRect()
    if (this.pointers.size === 1) {
      this.pan = { x: this.pan.x + e.clientX - p.x, y: this.pan.y + e.clientY - p.y }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      return this.layout()
    }
    const [a, b] = [...this.pointers.values()]
    const before = Math.hypot(a.x - b.x, a.y - b.y)
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const [c, d] = [...this.pointers.values()]
    const after = Math.hypot(c.x - d.x, c.y - d.y)
    if (before > 0) this.zoomAt((c.x + d.x) / 2 - box.left, (c.y + d.y) / 2 - box.top, after / before)
  }

  private readonly up = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId)
  }

  private gestureScale = 1

  private readonly gestureStart = (e: Event) => {
    e.preventDefault() // else the page itself zooms
    this.gestureScale = 1
  }

  private readonly gestureChange = (e: Event) => {
    e.preventDefault()
    const g = e as Event & { scale: number; clientX: number; clientY: number }
    const box = this.view.getBoundingClientRect()
    this.zoomAt(g.clientX - box.left, g.clientY - box.top, g.scale / this.gestureScale)
    this.gestureScale = g.scale
  }

  private readonly wheel = (e: WheelEvent) => {
    e.preventDefault()
    const box = this.view.getBoundingClientRect()
    if (e.ctrlKey || e.metaKey) return this.zoomAt(e.clientX - box.left, e.clientY - box.top, Math.exp(-e.deltaY / 200)) // trackpad pinch sends ctrl+wheel
    this.pan = { x: this.pan.x - e.deltaX, y: this.pan.y - e.deltaY }
    this.layout()
  }
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement | undefined>((done) => {
    const img = new Image()
    img.draggable = false
    img.onload = () => done(img)
    img.onerror = () => done(undefined)
    img.src = src
  })
}
