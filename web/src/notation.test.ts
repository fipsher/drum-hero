import { describe, expect, it } from 'vitest'
import { build, rock, type Chart } from './chart'
import { duration, keyLine, notate, writtenNote } from './notation'

const pads = (e: { hits: { pad: string }[] }) => e.hits.map((h) => h.pad).sort().join('+') || 'rest'
const shape = (events: { slots: number; hits: { pad: string }[] }[]) => events.map((e) => `${pads(e)}:${e.slots}`)

describe('notate', () => {
  it('writes a rock beat as eighth hats with snare on 2 and 4, kick in its own voice', () => {
    const [bar] = notate(build('r', 'R', 'x', 120, [rock]), 1, 1)
    expect(bar.number).toBe(1)
    expect(bar.start).toBe(2000) // one lead-in bar at 120 BPM
    expect(bar.beats.map((b) => b.grid)).toEqual([4, 4, 4, 4])
    expect(shape(bar.beats[0].hands)).toEqual(['hh:2', 'hh:2'])
    expect(shape(bar.beats[1].hands)).toEqual(['hh+snare:2', 'hh:2'])
    expect(shape(bar.beats[0].feet)).toEqual(['kick:4'])
    expect(shape(bar.beats[1].feet)).toEqual(['rest:4'])
  })

  it('picks triplets for a beat played in thirds', () => {
    const [bar] = notate(build('t', 'T', 'x', 90, [{ snare: 'xxx.........', t1: '...xxx......' }]), 1, 1)
    expect(bar.beats[0].grid).toBe(3)
    expect(shape(bar.beats[0].hands)).toEqual(['snare:1', 'snare:1', 'snare:1'])
    expect(bar.beats[2].grid).toBe(4) // empty beat: plain quarter rest
    expect(shape(bar.beats[2].hands)).toEqual(['rest:4'])
  })

  it('snaps slightly off-time notes (played/imported) onto the grid', () => {
    const chart: Chart = { id: 'h', title: 'H', genre: 'x', bpm: 120, notes: [
      { time: 2000 + 9, pad: 'snare' }, // 9 ms late on beat 1
      { time: 2250 - 12, pad: 'snare' }, // 12 ms early on the "and"
      { time: 2500 - 8, pad: 'hh' }, // early for beat 2: belongs to beat 2, not the end of beat 1
    ] }
    const [bar] = notate(chart, 1, 1)
    expect(shape(bar.beats[0].hands)).toEqual(['snare:2', 'snare:2'])
    expect(shape(bar.beats[1].hands)).toEqual(['hh:4'])
    expect(bar.beats[1].hands[0].hits[0].time).toBe(2492) // keeps the chart time, to match judgments
  })

  it('splits rests so they start on the beat halves', () => {
    const [bar] = notate(build('s', 'S', 'x', 120, [{ snare: '.x..............' }]), 1, 1)
    expect(shape(bar.beats[0].hands)).toEqual(['rest:1', 'snare:3'])
    const [bar2] = notate(build('s', 'S', 'x', 120, [{ snare: 'x...............' }]), 1, 1)
    expect(shape(bar2.beats[0].hands)).toEqual(['snare:4'])
    const [bar3] = notate(build('s', 'S', 'x', 120, [{ snare: '...x............' }]), 1, 1)
    expect(shape(bar3.beats[0].hands)).toEqual(['rest:2', 'rest:1', 'snare:1'])
  })

  it('returns the bars asked for, numbered as Play counts them', () => {
    const bars = notate(build('r', 'R', 'x', 120, [rock, rock, rock]), 2, 3)
    expect(bars.map((b) => b.number)).toEqual([2, 3])
    expect(shape(bars[0].beats[0].hands)).toEqual(['hh:2', 'hh:2'])
  })
})

describe('duration', () => {
  it('maps sixteenth-grid lengths', () => {
    expect([1, 2, 3, 4].map((s) => duration(s, 4))).toEqual([['16', 0, false], ['8', 0, false], ['8', 1, false], ['q', 0, false]])
  })
  it('maps triplet-grid lengths', () => {
    expect([1, 2, 3].map((s) => duration(s, 3))).toEqual([['8', 0, true], ['q', 0, true], ['q', 0, false]])
  })
})

describe('articulations', () => {
  it('keeps them on the written hits and puts the foot hi-hat with the kick', () => {
    const chart: Chart = { id: 'a', title: 'A', genre: 'x', bpm: 120, notes: [
      { time: 2000, pad: 'hh', art: 'open' }, { time: 2000, pad: 'kick' }, { time: 2500, pad: 'hh', art: 'foot' },
    ] }
    const [bar] = notate(chart, 1, 1)
    expect(bar.beats[0].hands[0].hits).toEqual([{ pad: 'hh', time: 2000, art: 'open' }])
    expect(bar.beats[1].feet[0].hits).toEqual([{ pad: 'hh', time: 2500, art: 'foot' }])
  })

  it('writes each articulation the usual way', () => {
    expect(writtenNote('snare')).toEqual({ key: 'c/5' })
    expect(writtenNote('hh', 'open')).toEqual({ key: 'g/5/x2', artic: 'ah' })
    expect(writtenNote('hh', 'foot')).toEqual({ key: 'd/4/x2' })
    expect(writtenNote('snare', 'ghost')).toEqual({ key: 'c/5', ghost: true })
    expect(writtenNote('snare', 'xstick')).toEqual({ key: 'c/5/cx' })
    expect(writtenNote('ride', 'bell')).toEqual({ key: 'f/5/d2' })
    expect(writtenNote('t1', 'accent')).toEqual({ key: 'e/5', artic: 'a>' })
  })

  it('orders keys bottom to top', () => {
    expect(['g/5/x2', 'd/4/x2', 'c/5', 'f/4'].sort((a, b) => keyLine(a) - keyLine(b))).toEqual(['d/4/x2', 'f/4', 'c/5', 'g/5/x2'])
  })
})
