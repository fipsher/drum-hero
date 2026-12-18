import { describe, expect, it } from 'vitest'
import { build, type Chart } from './chart'
import { History, addNote, changedBars, movePad, noteAt, padAtLine, recordBar, recordTime, removeNote, setArt, slotAt, type BarBox } from './edit'

// 120 BPM: beat 500 ms, bar 2000 ms; bar 1 starts at 2000 (one lead-in bar).
const chart = (): Chart => build('t', 'T', 'x', 120, [{ kick: 'x...', snare: '..x.' }, {}])
const box: BarBox = { number: 1, start: 2000, top: 100, spacing: 10, xs: [50, 100, 150, 200, 250] }

describe('padAtLine', () => {
  it('reads the drum key', () => {
    expect(padAtLine(3.5)).toBe('kick')
    expect(padAtLine(1.5)).toBe('snare')
    expect(padAtLine(2.4)).toBe('t3')
    expect(padAtLine(-0.5)).toBe('hh')
    expect(padAtLine(-1)).toBe('crash')
    expect(padAtLine(5)).toBeUndefined()
    expect(padAtLine(-2)).toBeUndefined()
  })
})

describe('slotAt', () => {
  it('snaps a point to the grid and the pad row', () => {
    expect(slotAt([box], 75, 115, 500, 4)).toEqual({ time: 2250, pad: 'snare', x: 75, y: 115 })
    expect(slotAt([box], 99, 95, 500, 4)).toEqual({ time: 2500, pad: 'hh', x: 100, y: 95 }) // rounds up to beat 2
    expect(slotAt([box], 170, 135, 500, 3)).toEqual({ time: 3167, pad: 'kick', x: 150 + 50 / 3, y: 135 })
    expect(slotAt([box], 120, 115, 500, 2)).toEqual({ time: 2750, pad: 'snare', x: 125, y: 115 }) // the 'and' of beat 2
  })

  it('is nothing outside the staves', () => {
    expect(slotAt([box], 300, 115, 500, 4)).toBeUndefined()
    expect(slotAt([box], 75, 400, 500, 4)).toBeUndefined()
  })
})

describe('note edits', () => {
  it('adds in time order without duplicates, removes, finds near', () => {
    let c = addNote(chart(), 2500, 'hh', 'open')
    expect(c.notes.map((n) => `${n.time}${n.pad}${n.art ?? ''}`)).toEqual(['2000kick', '2500hhopen', '3000snare'])
    c = addNote(c, 2500, 'hh')
    expect(c.notes.filter((n) => n.pad === 'hh')).toEqual([{ time: 2500, pad: 'hh' }])
    expect(noteAt(c, 2520, 'hh', 62)).toEqual({ time: 2500, pad: 'hh' })
    expect(noteAt(c, 2600, 'hh', 62)).toBeUndefined()
    expect(removeNote(c, 2500, 'hh').notes).toHaveLength(2)
  })

  it('drops an articulation the pad cannot have', () => {
    expect(addNote(chart(), 2500, 'kick', 'open').notes[1]).toEqual({ time: 2500, pad: 'kick' })
    const c = setArt(chart(), 3000, 'snare', 'ghost')
    expect(c.notes[1]).toEqual({ time: 3000, pad: 'snare', art: 'ghost' })
    expect(setArt(c, 3000, 'snare', undefined).notes[1]).toEqual({ time: 3000, pad: 'snare' })
    expect(movePad(c, 3000, 'snare', 't1').notes[1]).toEqual({ time: 3000, pad: 't1' })
  })

  it('leaves the chart it was given alone', () => {
    const c = chart()
    addNote(c, 2500, 'hh')
    expect(c.notes).toHaveLength(2)
  })

  it('lists the bars that differ', () => {
    const a = chart()
    expect(changedBars(a, a)).toEqual([])
    expect(changedBars(a, setArt(addNote(a, 4500, 'hh'), 2000, 'kick', 'accent'))).toEqual([1, 2])
  })
})

describe('History', () => {
  it('undoes, redoes and knows unsaved work', () => {
    const a = chart()
    const h = new History(a)
    expect(h.dirty).toBe(false)
    const b = addNote(a, 2500, 'hh')
    h.push(b)
    expect([h.now, h.edits, h.dirty]).toEqual([b, 1, true])
    expect(h.undo()).toBe(true)
    expect([h.now, h.dirty]).toEqual([a, false])
    expect(h.undo()).toBe(false)
    expect(h.redo()).toBe(true)
    expect(h.now).toBe(b)
    h.markSaved()
    expect(h.dirty).toBe(false)
    h.push(removeNote(b, 2500, 'hh'))
    expect(h.redo()).toBe(false) // a new edit drops the redo list
  })
})

describe('no-op edits', () => {
  it('return the same chart', () => {
    const c = chart()
    const n = c.notes[0]
    expect(setArt(c, n.time, n.pad, undefined)).toBe(c)
    expect(removeNote(c, 1, 'crash')).toBe(c)
    expect(addNote(c, n.time, n.pad)).toBe(c)
  })
  it('History ignores pushing the current chart', () => {
    const c = chart()
    const h = new History(c)
    h.push(c)
    expect([h.edits, h.dirty]).toEqual([0, false])
  })
})

describe('recordBar', () => {
  // 120 bpm: beat 500 ms, a 16th 125 ms; bar 2000–4000
  const c: Chart = {
    id: 'r', title: 'R', genre: 'x', bpm: 120,
    notes: [
      { time: 1875, pad: 'hh' },
      { time: 2000, pad: 'kick' },
      { time: 2500, pad: 'snare', art: 'ghost' },
      { time: 4000, pad: 'crash' },
    ],
  }

  it('replaces the bar with the hits snapped to the grid, leaving other bars alone', () => {
    const out = recordBar(c, 2000, 4000, [{ time: 2010, pad: 'kick' }, { time: 2990, pad: 'snare' }, { time: 3240, pad: 'hh' }], 125)
    expect(out.notes).toEqual([
      { time: 1875, pad: 'hh' },
      { time: 2000, pad: 'kick' },
      { time: 3000, pad: 'snare' },
      { time: 3250, pad: 'hh' },
      { time: 4000, pad: 'crash' },
    ])
  })

  it('counts a hit just before the bar as its first slot and drops one that snaps to the next bar', () => {
    const out = recordBar(c, 2000, 4000, [{ time: 1950, pad: 'kick' }, { time: 3960, pad: 'snare' }, { time: 1500, pad: 't1' }], 125)
    expect(out.notes.filter((n) => n.time >= 2000 && n.time < 4000)).toEqual([{ time: 2000, pad: 'kick' }])
    expect(out.notes).toContainEqual({ time: 1875, pad: 'hh' })
    expect(out.notes).not.toContainEqual({ time: 4000, pad: 'snare' })
  })

  it('merges two hits on one slot and pad', () => {
    const out = recordBar(c, 2000, 4000, [{ time: 2490, pad: 'snare' }, { time: 2520, pad: 'snare' }], 125)
    expect(out.notes.filter((n) => n.pad === 'snare')).toEqual([{ time: 2500, pad: 'snare' }])
  })

  it('snaps to triplets', () => {
    const out = recordBar(c, 2000, 4000, [{ time: 2170, pad: 'hh' }], 500 / 3)
    expect(out.notes).toContainEqual({ time: 2167, pad: 'hh' })
  })

  it('empties the bar when nothing was played', () => {
    expect(recordBar(c, 2000, 4000, [], 125).notes).toEqual([{ time: 1875, pad: 'hh' }, { time: 4000, pad: 'crash' }])
  })
})

describe('recordTime', () => {
  it('removes the offset like the judge, scaled by the rate', () => {
    expect(recordTime(1000, 0, 1)).toBe(1000)
    expect(recordTime(1000, 40, 1)).toBe(960)
    expect(recordTime(1000, 40, 0.5)).toBe(980)
  })
})
