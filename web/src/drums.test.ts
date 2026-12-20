import { describe, expect, it } from 'vitest'
import { chokes, PRESETS, velocityGain, voiceFor, VOICES } from './drums'

describe('voiceFor', () => {
  it('picks the articulation from the TD-1 default note', () => {
    expect(voiceFor('snare', 38)).toBe('snare')
    expect(voiceFor('snare', 40)).toBe('rim')
    expect(voiceFor('hh', 42)).toBe('hhClosed')
    expect(voiceFor('hh', 46)).toBe('hhOpen')
    expect(voiceFor('hh', 44)).toBe('hhPedal')
    expect(voiceFor('ride', 53)).toBe('bell')
    expect(voiceFor('hh', 22)).toBe('hhClosed') // TD-1KPX hi-hat edge, closed
    expect(voiceFor('hh', 26)).toBe('hhOpen') // TD-1KPX hi-hat edge, open
    expect(voiceFor('crash', 55)).toBe('crash') // crash edge
    expect(voiceFor('ride', 59)).toBe('ride') // ride edge
    expect(voiceFor('t3', 43)).toBe('t3')
  })

  it("falls back to the pad's plain voice when the module is remapped", () => {
    expect(voiceFor('crash', 46)).toBe('crash') // 46 is open hi-hat by default, but the Mac says crash
    expect(voiceFor('hh', 23)).toBe('hhClosed')
    expect(voiceFor('kick', 35)).toBe('kick')
  })
})

describe('velocityGain', () => {
  it('is 1 at full velocity and grows with velocity', () => {
    expect(velocityGain(127)).toBeCloseTo(1)
    expect(velocityGain(30)).toBeLessThan(velocityGain(64))
    expect(velocityGain(64)).toBeLessThan(velocityGain(100))
  })

  it('makes ghost notes clearly quieter but never silent', () => {
    expect(velocityGain(25)).toBeLessThan(0.3)
    expect(velocityGain(0)).toBeGreaterThan(0)
    expect(velocityGain(1)).toBeGreaterThan(0)
  })

  it('clamps out-of-range values', () => {
    expect(velocityGain(200)).toBeCloseTo(1)
    expect(velocityGain(-5)).toBe(velocityGain(0))
  })
})

describe('chokes', () => {
  it('closed and pedal hi-hat stop a ringing open hi-hat', () => {
    expect(chokes('hhClosed')).toBe(true)
    expect(chokes('hhPedal')).toBe(true)
    expect(chokes('hhOpen')).toBe(false)
    expect(chokes('snare')).toBe(false)
  })
})

describe('PRESETS', () => {
  it('every preset has a recipe for every voice', () => {
    for (const p of PRESETS) for (const v of VOICES) expect(p.voices[v], `${p.id}.${v}`).toBeDefined()
  })
})

describe('recorded kit', () => {
  it('is a preset with samples and synth fallback voices', () => {
    const rusty = PRESETS.find((p) => p.id === 'big-rusty')!
    expect(rusty.samples).toBe('big-rusty')
    expect(PRESETS.find((p) => p.id === 'gogodze')!.missing).toContain('crash')
    expect(rusty.voices).toBe(PRESETS[0].voices)
  })
})
