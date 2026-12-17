import { describe, expect, it } from 'vitest'
import { measure, offsets } from './calibrate'

describe('calibration', () => {
  const targets = [1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500]

  it('pairs hits with the nearest target, even far outside the judging window', () => {
    // 120 ms late: a Bluetooth speaker. A stray hit between targets is dropped.
    expect(offsets([1120, 1620, 1760, 2120], targets, 200)).toEqual([120, 120, 120])
  })

  it('takes the median, so one wild hit does not move it', () => {
    expect(measure([20, 22, 24, 21, 23, 180, 22])).toEqual({ delay: 22, spread: 1 })
  })

  it('needs enough hits', () => {
    expect(measure([20, 22, 24])).toBeUndefined()
  })
})
