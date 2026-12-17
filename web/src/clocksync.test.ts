import { describe, expect, it } from 'vitest'
import { ClockSync } from './clocksync'

describe('ClockSync', () => {
  // The Mac clock is 5000 ms ahead of the phone. One-way trips vary with Wi-Fi.
  const MAC_AHEAD = 5000
  const roundTrip = (s: ClockSync, at: number, up: number, down: number) => s.add(at, at + up + down, at + up + MAC_AHEAD)

  it('trusts the fastest round trip', () => {
    const s = new ClockSync()
    roundTrip(s, 0, 40, 5) // slow, lopsided: offset would be off by 17.5 ms
    roundTrip(s, 1000, 3, 3) // fast and even: exact
    roundTrip(s, 2000, 25, 30)
    expect(s.offset).toBe(MAC_AHEAD)
  })

  it('maps a Mac hit stamp back to phone time, removing the Wi-Fi delay', () => {
    const s = new ClockSync()
    roundTrip(s, 0, 4, 4)
    // Hit at phone time 10000 (Mac 15000), arrives 35 ms later after a slow Wi-Fi hop.
    expect(s.toPhone(15000, 10035)).toBe(10000)
  })

  it('falls back to arrival time before the first pong, and never returns a time after arrival', () => {
    const s = new ClockSync()
    expect(s.toPhone(15000, 10035)).toBe(10035)
    roundTrip(s, 0, 4, 4)
    expect(s.toPhone(15100, 10035)).toBe(10035) // would map to 10100: impossible, so clamp
  })

  it('reports median round trip and jitter', () => {
    const s = new ClockSync()
    for (const [i, rtt] of [10, 12, 14, 11, 40].entries()) roundTrip(s, i * 1000, rtt / 2, rtt / 2)
    expect(s.latency).toEqual({ rtt: 12, jitter: 2 })
  })
})
