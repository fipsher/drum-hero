// Chart (song) format and the demo songs bundled into the static build.

export type Pad = 'kick' | 'snare' | 'hh' | 't1' | 't2' | 't3' | 'crash' | 'ride'

/** How a note is played. Display only: judging looks at pad and time. */
export type Art = 'open' | 'half' | 'foot' | 'accent' | 'ghost' | 'rim' | 'xstick' | 'flam' | 'bell' | 'choke'

/** Articulations each pad can have; no `art` = a plain hit. */
export const ARTS: Record<Pad, Art[]> = {
  hh: ['open', 'half', 'foot', 'accent'],
  snare: ['ghost', 'accent', 'rim', 'xstick', 'flam'],
  ride: ['bell', 'accent'],
  crash: ['choke', 'accent'],
  kick: ['accent'], t1: ['accent'], t2: ['accent'], t3: ['accent'],
}

/** One note: `time` in ms from song start. */
export type Note = { time: number; pad: Pad; art?: Art }

export type Chart = {
  id: string
  title: string
  genre: string
  bpm: number
  notes: Note[] // sorted by time
  audio?: string // file name in the Mac's songs folder, served at /api/songs/audio/<file>
  audioStartMs?: number // chart ms where the audio file's start plays
  youtube?: { id: string; startMs: number } // a YouTube video as the music (used when there is no `audio`); startMs: chart ms where video 0:00 plays
  edited?: boolean // saved from the editor: the .mid import leaves it alone
}

/** Lanes left to right, as on the kit. Kick has no lane: it is a bar across all of them. */
export const LANES: Pad[] = ['hh', 'crash', 'snare', 't1', 't2', 't3', 'ride']

export const PAD_NAME: Record<Pad, string> = {
  kick: 'Kick', snare: 'Snare', hh: 'Hi-hat', t1: 'Tom 1', t2: 'Tom 2', t3: 'Tom 3', crash: 'Crash', ride: 'Ride',
}

export const PAD_COLOR: Record<Pad, string> = {
  kick: '#F5A623', snare: '#EF5A5A', hh: '#F2D649', t1: '#4F8BF5', t2: '#2EC4B6', t3: '#9B6BF2', crash: '#E7E9EE', ride: '#F28C38',
}

/** How the highway and tabs hint an articulation: accents bigger, ghosts smaller and dimmer, open hi-hat hollow. */
export function noteLook(art?: Art) {
  return { scale: art === 'accent' ? 1.3 : art === 'ghost' ? 0.7 : 1, alpha: art === 'ghost' ? 0.55 : 1, hollow: art === 'open' }
}

// shortcut: TD-1 default note map, hard-coded; move to backend storage when pad mapping is built (CLAUDE.md).
export const NOTE_TO_PAD: Record<number, Pad> = {
  36: 'kick', 38: 'snare', 40: 'snare', 48: 't1', 45: 't2', 43: 't3',
  42: 'hh', 46: 'hh', 44: 'hh', 22: 'hh', 26: 'hh', 49: 'crash', 55: 'crash', 51: 'ride', 59: 'ride', 53: 'ride',
}

/** Bars of lead-in before the first note, filled by the metronome count-in. */
export const LEAD_IN_BARS = 1

export const beatMs = (bpm: number) => 60000 / bpm

/** Length of a chart in ms, up to its last note. */
export const chartLength = (c: Chart) => (c.notes.at(-1)?.time ?? 0)

/** One bar written as a step grid per pad: 'x' = hit, anything else = rest. All rows of a bar have the same length. */
export type Bar = Partial<Record<Pad, string>>

export function build(id: string, title: string, genre: string, bpm: number, bars: Bar[]): Chart {
  const barMs = beatMs(bpm) * 4
  const notes: Note[] = []
  bars.forEach((bar, b) => {
    for (const [pad, row] of Object.entries(bar) as [Pad, string][]) {
      const stepMs = barMs / row.length
      ;[...row].forEach((ch, i) => {
        if (ch === 'x') notes.push({ time: Math.round((b + LEAD_IN_BARS) * barMs + i * stepMs), pad })
      })
    }
  })
  notes.sort((a, b) => a.time - b.time)
  return { id, title, genre, bpm, notes }
}

export const times = (n: number, bar: Bar) => Array<Bar>(n).fill(bar)

export const rock: Bar = { hh: 'x.x.x.x.x.x.x.x.', snare: '....x.......x...', kick: 'x.......x.......' }
const rockFill: Bar = { snare: 'x.x.x.x.........', t1: '........x.x.....', t3: '............x.x.', kick: 'x...............' }

const disco: Bar = { hh: '..x...x...x...x.', snare: '....x.......x...', kick: 'x...x...x...x...' }

const funk: Bar = { hh: 'x.x.x.x.x.x.x.x.', snare: '....x..x.x..x...', kick: 'x..x..x...x.....' }

// 12 steps per bar = eighth-note triplets.
const shuffle: Bar = { ride: 'x.xx.xx.xx.x', snare: '...x.....x..', kick: 'x.....x.....' }

export const withCrash = (bar: Bar): Bar => ({ ...bar, crash: 'x' })

export const DEMO_SONGS: Chart[] = [
  build('backbeat-basics', 'Backbeat Basics', 'Rock', 88, [
    withCrash(rock), ...times(6, rock), rockFill, withCrash(rock), ...times(6, rock), rockFill, withCrash(rock),
  ]),
  build('four-on-the-floor', 'Four on the Floor', 'Disco', 118, [withCrash(disco), ...times(15, disco), withCrash(disco)]),
  build('ghost-note-groove', 'Ghost Note Groove', 'Funk', 96, [withCrash(funk), ...times(14, funk), rockFill, withCrash(funk)]),
  build('shuffle-street', 'Shuffle Street', 'Blues', 104, [withCrash(shuffle), ...times(15, shuffle), withCrash(shuffle)]),
]

/** One bar of a linear pattern: one limb per step, k = kick, h = hi-hat, s = snare, . = rest. */
const linear = (seq: string): Bar => ({
  kick: seq.replace(/[^k]/g, '.').replace(/k/g, 'x'),
  hh: seq.replace(/[^h]/g, '.').replace(/h/g, 'x'),
  snare: seq.replace(/[^s]/g, '.').replace(/s/g, 'x'),
})

const hh8 = 'x.x.x.x.x.x.x.x.'
const back = '....x.......x...'

/** Short loops to drill. `genre` is the kind of exercise; `bpm` is the goal tempo. All 4/4. */
export const GROOVES: Chart[] = [
  build('sixteenth-hats', 'Sixteenth hat groove', 'Beats', 100, [
    { hh: 'xxxxxxxxxxxxxxxx', snare: back, kick: 'x......x.x......' },
    { hh: 'xxxxxxxxxxxxxxxx', snare: back, kick: 'x.....x...x.....' },
  ]),
  build('half-time', 'Half-time groove', 'Beats', 85, [
    { hh: hh8, snare: '........x.......', kick: 'x.....x...x.....' },
    { hh: hh8, snare: '........x.......', kick: 'x.....x.......x.' },
  ]),
  build('ghost-backbeat', 'Ghost note backbeat', 'Ghost notes', 95, [
    { hh: hh8, snare: '...xx..x.x.xx..x', kick: 'x.....x...x.....' },
    { hh: hh8, snare: '.x..x..x.x..x.x.', kick: 'x.x.......x.....' },
  ]),
  build('tom-triplets', 'Tom triplet fill', 'Fills', 90, [
    rock,
    { snare: 'xxx.........', t1: '...xxx......', t2: '......xxx...', t3: '.........xxx', kick: 'x.....x.....' },
  ]),
  build('round-the-toms', 'Sixteenths round the toms', 'Fills', 100, [
    rock,
    { snare: 'xxxx............', t1: '....xxxx........', t2: '........xxxx....', t3: '............xxxx', kick: 'x...x...x...x...' },
  ]),
  build('linear-16ths', 'Linear 16ths', 'Linear', 100, [linear('khshkhhskhshkshh'), linear('khskhhskkhshkhss')]),
  build('kick-under-ride', 'Kick under the ride', 'Independence', 90, [
    { ride: hh8, snare: back, kick: 'x.......x.......' },
    { ride: hh8, snare: back, kick: 'x.....x.x.......' },
    { ride: hh8, snare: back, kick: 'x.......x.x.....' },
    { ride: hh8, snare: back, kick: 'x..x..x...x.....' },
  ]),
]

/** Songs shown in the library: the bundled demos, the original rock songs (main.ts adds them), plus the Mac's `songs/*.json`. */
export const LIBRARY: Chart[] = [...DEMO_SONGS]

const PADS = new Set<string>(Object.keys(PAD_NAME))

/** A chart from a file (untrusted): checks the shape, sorts the notes; undefined if it doesn't fit. */
export function parseChart(x: unknown): Chart | undefined {
  const c = x as Partial<Chart> | null
  const ok =
    typeof c === 'object' && c !== null &&
    typeof c.id === 'string' && /^[\w-]{1,60}$/.test(c.id) &&
    typeof c.title === 'string' && c.title.length > 0 && c.title.length <= 100 &&
    typeof c.genre === 'string' && c.genre.length <= 40 &&
    typeof c.bpm === 'number' && c.bpm >= 30 && c.bpm <= 300 &&
    Array.isArray(c.notes) && c.notes.length > 0 && c.notes.length <= 50000 &&
    c.notes.every((n) => typeof n?.time === 'number' && Number.isFinite(n.time) && n.time >= 0 && PADS.has(n.pad)) &&
    (c.audio == null || (typeof c.audio === 'string' && /^[^/\\.][^/\\]{0,199}\.(mp3|m4a|wav|aac)$/i.test(c.audio))) &&
    (c.audioStartMs == null || (typeof c.audioStartMs === 'number' && Math.abs(c.audioStartMs) <= 600_000)) &&
    (c.youtube == null ||
      (typeof c.youtube === 'object' && typeof c.youtube.id === 'string' && /^[\w-]{11}$/.test(c.youtube.id) &&
        (c.youtube.startMs == null || (typeof c.youtube.startMs === 'number' && Math.abs(c.youtube.startMs) <= 600_000))))
  if (!ok) return undefined
  return {
    id: c.id!, title: c.title!, genre: c.genre || 'Other', bpm: c.bpm!,
    notes: c.notes!
      .map((n) => ({ time: n.time, pad: n.pad, ...(ARTS[n.pad].includes(n.art as Art) ? { art: n.art } : {}) }))
      .sort((a, b) => a.time - b.time),
    ...(typeof c.audio === 'string' ? { audio: c.audio, audioStartMs: c.audioStartMs ?? 0 } : {}),
    ...(c.youtube ? { youtube: { id: c.youtube.id, startMs: c.youtube.startMs ?? 0 } } : {}),
    ...(c.edited === true ? { edited: true } : {}),
  }
}

/** Adds valid charts from the Mac, skipping broken ones and ids already taken. */
/** A song file the player picked: the chart, or why it can't be imported. */
export function readSongFile(text: string, isBuiltIn: (id: string) => boolean): Chart | string {
  let x: unknown
  try {
    x = JSON.parse(text)
  } catch {
    return 'This file is not JSON. Check it for a missing comma or bracket.'
  }
  const c = parseChart(x)
  if (!c) return 'This is not a Drum Hero song: it needs id, title, genre, bpm and notes (see protocol.md).'
  if (isBuiltIn(c.id)) return `"${c.id}" is the id of a built-in song. Change the id in the file.`
  return c
}

export function addSongs(raw: unknown[]) {
  for (const c of raw.map(parseChart))
    if (c && !LIBRARY.some((s) => s.id === c.id) && !GROOVES.some((g) => g.id === c.id)) LIBRARY.push(c)
}

export const findChart = (id: string) => [...LIBRARY, ...GROOVES].find((c) => c.id === id)
export const isGroove = (c: Chart) => GROOVES.includes(c)

export const barMsOf = (c: Chart) => beatMs(c.bpm) * 4

/** Where Play starts: about `leadMs` before the first note, on a bar line, so a long empty intro isn't sat through. */
export const playStartMs = (c: Chart, leadMs = 5000) =>
  Math.max(0, Math.floor(((c.notes[0]?.time ?? 0) - leadMs) / barMsOf(c)) * barMsOf(c))

/** Bar number (1-based, lead-in excluded) at chart time `ms`. +1 ms: note times are rounded, so a downbeat can sit just before its bar. */
export const barAt = (c: Chart, ms: number) => Math.floor((ms + 1) / barMsOf(c)) - LEAD_IN_BARS + 1

/** Chart time where bar `bar` (1-based) starts. */
export const barStart = (c: Chart, bar: number) => (bar + LEAD_IN_BARS - 1) * barMsOf(c)

export const totalBars = (c: Chart) => barAt(c, chartLength(c))
