// The original drum sheet above the song in the editor: pages from the Mac (`sheets/<id>/`, protocol.md "Original sheet")
// and an optional line map, so the strip shows the staff line with the bar being edited.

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
