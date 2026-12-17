// Calibration maths: pair each hit with its target and take a robust average. Pure, so it is tested.

/** Offset of each hit from its nearest target, in ms; hits further than `maxMs` from any target are dropped. */
export function offsets(hits: number[], targets: number[], maxMs: number) {
  return hits.flatMap((h) => {
    const nearest = targets.reduce((a, b) => (Math.abs(b - h) < Math.abs(a - h) ? b : a), Infinity)
    return Math.abs(h - nearest) <= maxMs ? [h - nearest] : []
  })
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Median offset and spread (median distance from it), rounded to ms. Undefined with too few hits to trust. */
export function measure(offsets: number[], minHits = 6) {
  if (offsets.length < minHits) return undefined
  const delay = median(offsets)
  return { delay: Math.round(delay), spread: Math.round(median(offsets.map((o) => Math.abs(o - delay)))) }
}
