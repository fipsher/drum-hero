import { describe, expect, it } from 'vitest'
import { LIBRARY, addSongs, parseChart } from './chart'

const good = { id: 'my-song', title: 'My Song', genre: 'Rock', bpm: 100, notes: [{ time: 3000, pad: 'snare' }, { time: 2400, pad: 'kick' }] }

describe('songs from the Mac', () => {
  it('accepts a valid chart and sorts its notes', () => {
    expect(parseChart(good)?.notes.map((n) => n.pad)).toEqual(['kick', 'snare'])
  })

  it.each([
    ['bad id', { ...good, id: '../x' }],
    ['no title', { ...good, title: '' }],
    ['silly bpm', { ...good, bpm: 0 }],
    ['unknown pad', { ...good, notes: [{ time: 1, pad: 'cowbell' }] }],
    ['NaN time', { ...good, notes: [{ time: NaN, pad: 'kick' }] }],
    ['no notes', { ...good, notes: [] }],
    ['not an object', 'x'],
    ['null', null],
  ])('rejects %s', (_, chart) => {
    expect(parseChart(chart)).toBeUndefined()
  })

  it('skips broken files and duplicate ids', () => {
    const before = LIBRARY.length
    addSongs([good, { ...good }, { broken: true }, { ...good, id: 'backbeat-basics' }])
    expect(LIBRARY.length).toBe(before + 1)
  })
})

describe('song audio fields', () => {
  const base = { id: 'x', title: 'X', genre: 'Rock', bpm: 120, notes: [{ time: 0, pad: 'kick' }] }
  it('keeps a plain audio file name and its start', () => {
    expect(parseChart({ ...base, audio: 'My Song.m4a', audioStartMs: 2000 })).toMatchObject({ audio: 'My Song.m4a', audioStartMs: 2000 })
    expect(parseChart({ ...base, audio: null })?.audio).toBeUndefined()
  })
  it.each(['../secret.mp3', 'a/b.mp3', '.hidden.mp3', 'song.exe', 'song.ogg'])('rejects audio %s', (audio) => {
    expect(parseChart({ ...base, audio })).toBeUndefined()
  })
})
