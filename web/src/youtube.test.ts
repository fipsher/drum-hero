import { describe, expect, it } from 'vitest'
import { steer } from './youtube'

describe('steer the video toward the song', () => {
  it('pauses with the song', () => {
    expect(steer(null, 30, true)).toEqual({ play: false })
    expect(steer(null, 30, false)).toEqual({})
  })
  it('holds at 0:00 during a count-in before the video starts', () => {
    expect(steer(-2, 0, false)).toEqual({})
    expect(steer(-2, 12, true)).toEqual({ seek: 0, play: false }) // practice jumped back before the start
  })
  it('starts it, seeking only when it is off by more than the drift limit', () => {
    expect(steer(10, 10.1, false)).toEqual({ play: true })
    expect(steer(10, 9.5, true)).toEqual({ seek: 10 })
    expect(steer(10, 10.05, true)).toEqual({})
  })
})
