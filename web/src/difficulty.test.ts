import { describe, expect, it } from 'vitest'
import { GROOVES, LIBRARY, build, rock, times } from './chart'
import { stars } from './difficulty'
import { ROCK_SONGS } from './rock'

describe('difficulty stars', () => {
  it('a slow 8th-note rock beat is 1 star', () => {
    expect(stars(build('a', 'A', 'Rock', 84, times(16, rock)))).toBe(1)
  })

  it('16th-note double kick at 180 is 5 stars', () => {
    expect(stars(build('b', 'B', 'Metal', 180, times(16, { ride: 'x...x...x...x...', snare: '....x.......x...', kick: 'xxxxxxxxxxxxxxxx' })))).toBe(5)
  })

  it('the same beat gets harder when it gets faster', () => {
    const slow = build('s', 'S', 'Rock', 80, times(16, rock))
    const fast = build('f', 'F', 'Rock', 200, times(16, rock))
    expect(stars(fast)).toBeGreaterThan(stars(slow))
  })

  it('does not depend on where the chart starts', () => {
    const c = build('c', 'C', 'Rock', 120, times(16, { hh: 'xxxxxxxxxxxxxxxx', snare: '....x.......x...', kick: 'x..x..x...x.....' }))
    expect(stars({ ...c, notes: c.notes.map((x) => ({ ...x, time: x.time + 37 })) })).toBe(stars(c))
  })

  it.each(ROCK_SONGS.map(([c, want]) => [c.title, c, want] as const))('%s scores the stars it was written for', (_, c, want) => {
    expect(stars(c)).toBe(want)
  })

  it('every level has songs, and ids are unique', () => {
    for (const s of [1, 2, 3, 4, 5]) expect(ROCK_SONGS.filter(([, w]) => w === s).length).toBeGreaterThanOrEqual(4)
    const ids = [...LIBRARY, ...ROCK_SONGS.map(([c]) => c), ...GROOVES].map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
