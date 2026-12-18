import { describe, expect, it } from 'vitest'
import { TAB_ROWS, tabLayout } from './tabs'

describe('tabLayout', () => {
  it('fits two bars right of the playhead on a wide screen, whatever the tempo', () => {
    for (const bpm of [60, 120, 180]) {
      const { playX, pxPerMs } = tabLayout(800, bpm)
      const barMs = (60000 / bpm) * 4
      expect(playX + 2 * barMs * pxPerMs).toBeCloseTo(800)
    }
  })
  it('fits fewer bars on a narrow (portrait) screen', () => {
    const { playX, pxPerMs } = tabLayout(360, 120)
    expect(playX + 1.25 * 2000 * pxPerMs).toBeCloseTo(360)
  })
  it('moves the playhead right of a video on the left', () => {
    expect(tabLayout(800, 120, 240).playX).toBe(252)
    expect(tabLayout(800, 120).playX).toBeLessThan(252)
  })
  it('the past part shows what fits between the labels and the playhead', () => {
    const l = tabLayout(800, 120)
    expect(34 + l.behindMs * l.pxPerMs).toBeCloseTo(l.playX)
  })
})

describe('TAB_ROWS', () => {
  it('has every pad once, cymbals on top and kick at the bottom', () => {
    expect(new Set(TAB_ROWS).size).toBe(8)
    expect(TAB_ROWS[0]).toBe('crash')
    expect(TAB_ROWS.at(-1)).toBe('kick')
  })
})
