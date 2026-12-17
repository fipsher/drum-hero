import { describe, expect, it } from 'vitest'
import { DEMO_SONGS, GROOVES, type Note } from './chart'
import { ROCK_SONGS } from './rock'
import { Judge } from './judge'

const notes: Note[] = [
  { time: 1000, pad: 'snare' },
  { time: 1000, pad: 'kick' },
  { time: 1100, pad: 'snare' },
  { time: 2000, pad: 'hh' },
]

describe('Judge', () => {
  it('scores perfect within ±25 ms and good within ±60 ms', () => {
    const j = new Judge(notes)
    expect(j.hit('snare', 1025)?.kind).toBe('perfect')
    expect(j.hit('kick', 940)?.kind).toBe('good')
    expect(j.hit('hh', 2061)).toBeUndefined()
  })

  it('reports early hits as negative offsets', () => {
    expect(new Judge(notes).hit('kick', 990)?.offset).toBe(-10)
  })

  it('matches the nearest open note of the same pad', () => {
    const j = new Judge(notes)
    expect(j.hit('snare', 1080)?.index).toBe(2)
    expect(j.hit('snare', 1040)?.index).toBe(0)
  })

  it('does not let a stray hit use up the next note', () => {
    const j = new Judge(notes)
    expect(j.hit('snare', 1000)?.index).toBe(0)
    expect(j.hit('snare', 1001)).toBeUndefined() // 1100 is 99 ms away: outside the window
    expect(j.hit('snare', 1100)?.index).toBe(2)
  })

  it('turns notes into misses once their window has passed', () => {
    const j = new Judge(notes)
    j.hit('snare', 1000)
    expect(j.expire(1060).map((m) => m.index)).toEqual([])
    expect(j.expire(1061).map((m) => m.index)).toEqual([1])
    expect(j.combo).toBe(0)
    expect(j.hit('kick', 1000)).toBeUndefined() // already a miss
  })

  it('applies the calibration offset to hits and misses', () => {
    const j = new Judge(notes, 30) // hits register 30 ms late on this device
    expect(j.hit('snare', 1030)).toMatchObject({ kind: 'perfect', offset: 0 })
    expect(j.expire(1090)).toEqual([])
    expect(j.expire(1091).map((m) => m.index)).toEqual([1])
  })

  it('keeps windows and offsets in real ms at a slower tempo', () => {
    const j = new Judge(notes)
    j.rate = 0.5 // half speed: 1 real ms = 0.5 chart ms
    expect(j.hit('snare', 1025)).toMatchObject({ kind: 'good', offset: 50 })
    expect(j.hit('kick', 969)).toBeUndefined() // 31 chart ms early = 62 real ms: outside
    expect(j.hit('kick', 971)).toMatchObject({ kind: 'good', offset: -58 })
  })

  it('keeps combo, multiplier, score and accuracy', () => {
    const j = new Judge(notes)
    j.hit('snare', 1000) // perfect ×1
    j.hit('kick', 1050) // good ×1
    expect(j.combo).toBe(2)
    expect(j.score).toBe(150)
    j.expire(5000) // 2 misses
    expect(j.combo).toBe(0)
    expect(j.maxCombo).toBe(2)
    expect(j.accuracy).toBeCloseTo((1 + 0.5) / 4)
  })
})

describe('late delivery (kit over Wi-Fi)', () => {
  it('still judges a hit that arrives after its window, if expiry waits out the grace', () => {
    const j = new Judge([{ time: 1000, pad: 'snare' }])
    // Hit at Mac time 1040 (good), delivered at 1110 after a slow hop; the frame before delivery runs at 1100.
    expect(j.expire(1100 - 100)).toEqual([]) // with 100 ms grace the note is still open
    expect(j.hit('snare', 1040)?.kind).toBe('good')
    expect(new Judge([{ time: 1000, pad: 'snare' }]).expire(1100)).toHaveLength(1) // without grace it was already gone
  })
})

describe('demo songs', () => {
  it('are sorted, start after the lead-in and use known pads', () => {
    for (const s of [...DEMO_SONGS, ...ROCK_SONGS.map(([c]) => c), ...GROOVES]) {
      expect(s.notes.length).toBeGreaterThan(GROOVES.includes(s) ? 10 : 50)
      expect(s.notes[0].time).toBeGreaterThanOrEqual(60000 / s.bpm * 4 - 1)
      s.notes.forEach((n, i) => i && expect(n.time).toBeGreaterThanOrEqual(s.notes[i - 1].time))
    }
  })

  it('linear grooves never put two notes together', () => {
    const times = GROOVES.find((g) => g.genre === 'Linear')!.notes.map((n) => n.time)
    expect(new Set(times).size).toBe(times.length)
  })
})
