import { describe, expect, it } from 'vitest'
import { LIBRARY, addSongs, parseChart, playStartMs, readSongFile } from './chart'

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

describe('youtube field', () => {
  const base = { id: 'x', title: 'X', genre: 'Rock', bpm: 120, notes: [{ time: 0, pad: 'kick' }] }
  it('keeps a video id and its start', () => {
    expect(parseChart({ ...base, youtube: { id: 'UprcpdwuwCg', startMs: -4000 } })?.youtube).toEqual({ id: 'UprcpdwuwCg', startMs: -4000 })
    expect(parseChart({ ...base, youtube: { id: 'UprcpdwuwCg' } })?.youtube).toEqual({ id: 'UprcpdwuwCg', startMs: 0 })
  })
  it.each([{ id: 'x' }, { id: 'UprcpdwuwCg"><' }, { id: 'UprcpdwuwCg', startMs: '0' }, 'UprcpdwuwCg'])('rejects %j', (youtube) => {
    expect(parseChart({ ...base, youtube })).toBeUndefined()
  })
})

describe('playStartMs', () => {
  it('skips a long empty intro, starting about 5 s before the first note on a bar line', () => {
    const c = { id: 'h', title: 'H', genre: 'Rock', bpm: 90, notes: [{ time: 21333, pad: 'kick' as const }] }
    expect(playStartMs(c)).toBeCloseTo(16000) // bar 7 of 2667 ms: 5.3 s before the drums
  })
  it('starts at 0 when the first note comes soon anyway', () => {
    expect(playStartMs({ id: 'b', title: 'B', genre: 'Rock', bpm: 120, notes: [{ time: 2000, pad: 'kick' }] })).toBe(0)
  })
})

describe('readSongFile', () => {
  const song = { id: 'heathens', title: 'Heathens', genre: 'Alt rock', bpm: 90, youtube: { id: 'UprcpdwuwCg', startMs: -18299 }, notes: [{ time: 24000, pad: 'kick' }] }
  const none = () => false
  it('reads a song file', () => {
    const c = readSongFile(JSON.stringify(song), none)
    expect(typeof c === 'object' && c.youtube).toEqual({ id: 'UprcpdwuwCg', startMs: -18299 })
  })
  it('explains what is wrong', () => {
    expect(readSongFile('{"id": "x",', none)).toMatch(/not JSON/)
    expect(readSongFile('{"hello": 1}', none)).toMatch(/not a Drum Hero song/)
    expect(readSongFile(JSON.stringify(song), (id) => id === 'heathens')).toMatch(/built-in/)
  })
})
