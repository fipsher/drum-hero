import { describe, expect, it } from 'vitest'
import { barStart, type Chart } from './chart'
import { Judge } from './judge'
import { summarize } from './summary'

// 120 BPM: a bar is 2000 ms, bar 1 starts at 2000 (after the lead-in bar).
const chart: Chart = { id: 't', title: 'T', genre: 'Test', bpm: 120, notes: [] }
chart.notes = [1, 2, 5, 6, 7, 9].flatMap((bar) => [
  { time: barStart(chart, bar), pad: 'kick' as const },
  { time: barStart(chart, bar) + 1000, pad: 'snare' as const },
])

describe('summarize', () => {
  it('counts hits per pad, averages offsets and bins timing', () => {
    const j = new Judge(chart.notes)
    j.hit('kick', barStart(chart, 1) - 12) // −12 ms → bin 4 (−20..−10)
    j.hit('snare', barStart(chart, 1) + 1000 + 30) // +30 ms → bin 9
    const s = summarize(chart, j)
    expect(s.pads.find((p) => p.pad === 'kick')).toMatchObject({ notes: 1, hits: 1, misses: 0, avgOffset: -12 }) // unreached notes don't count
    expect(s.avgOffset).toBe(9)
    expect(s.bins[4]).toBe(1)
    expect(s.bins[9]).toBe(1)
  })

  it('finds the 4-bar section with the most misses', () => {
    const j = new Judge(chart.notes)
    j.expire(barStart(chart, 8)) // misses every note in bars 1–7
    const s = summarize(chart, j)
    expect(s.weakest).toEqual({ from: 5, to: 8, misses: 6 }) // bars 5, 6, 7 (2 notes each) beat bars 1–2 (4)
  })

  it('puts a rounded downbeat in its own bar', () => {
    const odd: Chart = { id: 'o', title: 'O', genre: 'Test', bpm: 88, notes: [] } // bar = 2727.27… ms
    odd.notes = [{ time: Math.round(barStart(odd, 1)), pad: 'crash' }] // 2727, just before the exact start
    const j = new Judge(odd.notes)
    j.expire(10000)
    expect(summarize(odd, j).weakest).toEqual({ from: 1, to: 1, misses: 1 })
  })

  it('has no weakest section without misses', () => {
    expect(summarize(chart, new Judge(chart.notes)).weakest).toBeUndefined()
  })
})
