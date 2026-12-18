import { describe, expect, it } from 'vitest'
import { withFlag, withoutFlags } from './flags'

describe('flags', () => {
  it('adds a bar once, in order', () => {
    expect(withFlag(withFlag(withFlag({}, 's', 18), 's', 17), 's', 18)).toEqual({ s: [17, 18] })
  })

  it('removes bars and drops a song with none left', () => {
    expect(withoutFlags({ s: [17, 18], t: [3] }, 's', [17])).toEqual({ s: [18], t: [3] })
    expect(withoutFlags({ s: [17], t: [3] }, 's', [17, 40])).toEqual({ t: [3] })
    expect(withoutFlags({ t: [3] }, 's', [1])).toEqual({ t: [3] })
  })
})
