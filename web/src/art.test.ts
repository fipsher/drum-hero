import { describe, expect, it } from 'vitest'
import { noteLook, parseChart } from './chart'

const song = (notes: unknown[], extra = {}) => ({ id: 's', title: 'S', genre: 'x', bpm: 100, notes, ...extra })

describe('articulations in song files', () => {
  it('keeps an articulation the pad can have', () => {
    const c = parseChart(song([{ time: 2400, pad: 'hh', art: 'open' }, { time: 2600, pad: 'snare', art: 'ghost' }]))!
    expect(c.notes).toEqual([{ time: 2400, pad: 'hh', art: 'open' }, { time: 2600, pad: 'snare', art: 'ghost' }])
  })

  it('drops an unknown articulation or one the pad cannot have, keeping the note', () => {
    const c = parseChart(song([{ time: 2400, pad: 'kick', art: 'open' }, { time: 2600, pad: 'hh', art: 'wobble' }]))!
    expect(c.notes).toEqual([{ time: 2400, pad: 'kick' }, { time: 2600, pad: 'hh' }])
  })

  it('keeps edited only when true', () => {
    expect(parseChart(song([{ time: 2400, pad: 'kick' }], { edited: true }))!.edited).toBe(true)
    expect(parseChart(song([{ time: 2400, pad: 'kick' }], { edited: 'yes' }))!.edited).toBeUndefined()
  })
})

describe('noteLook', () => {
  it('draws accents bigger, ghosts smaller and dimmer, open hats hollow', () => {
    expect(noteLook()).toEqual({ scale: 1, alpha: 1, hollow: false })
    expect(noteLook('accent').scale).toBeGreaterThan(1)
    expect(noteLook('ghost')).toEqual({ scale: 0.7, alpha: 0.55, hollow: false })
    expect(noteLook('open').hollow).toBe(true)
    expect(noteLook('bell')).toEqual({ scale: 1, alpha: 1, hollow: false })
  })
})
