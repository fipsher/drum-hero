import { describe, expect, it } from 'vitest'
import { trackStart } from './clock'

// Clock anchor: chart ms 0 plays at context time 10 s.
describe('trackStart', () => {
  it('schedules the audio start ahead when it is still to come', () => {
    expect(trackStart(10, 0, 1, 2000, 9)).toEqual({ when: 12, offset: 0 })
  })
  it('joins in the middle when the song is under way (loop start, tempo change)', () => {
    // From chart ms 5000 at context 10 s: audio start (chart 2000) was at 7 s; now 10 s → 3 s in.
    expect(trackStart(10, 5000, 1, 2000, 10)).toEqual({ when: 10, offset: 3 })
  })
  it('follows the tempo: at 0.5× the audio plays slower and is half as far in', () => {
    const r = trackStart(10, 5000, 0.5, 2000, 10)
    expect(r.when).toBe(10)
    expect(r.offset).toBeCloseTo(3) // 3000 chart ms before the anchor = 6 s of context time = 3 s of audio at 0.5×
  })
})
