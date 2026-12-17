// Maps the Mac's clock onto this device's performance.now(), from ping/pong round trips (docs/latency.md).
// With it, a kit hit is judged at the moment the Mac stamped it, so Wi-Fi delay and jitter drop out.

type Sample = { rtt: number; offset: number }

const KEEP = 30

export class ClockSync {
  private samples: Sample[] = []

  /** One round trip: ping sent at `sent`, pong (carrying Mac time `macT`) received at `received`, both performance.now(). */
  add(sent: number, received: number, macT: number) {
    const rtt = received - sent
    if (rtt < 0) return
    this.samples.push({ rtt, offset: macT - (sent + received) / 2 })
    if (this.samples.length > KEEP) this.samples.shift()
  }

  get ready() {
    return this.samples.length > 0
  }

  /** Mac time minus phone time, from the fastest round trip: it waited in the fewest queues, so it is the most exact. */
  get offset() {
    return this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset
  }

  /** Phone time of a Mac timestamp; never later than `arrivedAt`, which is when we certainly knew about it. */
  toPhone(macT: number, arrivedAt: number) {
    return this.ready ? Math.min(macT - this.offset, arrivedAt) : arrivedAt
  }

  /** Median round trip and its typical spread (median distance from it), in whole ms. */
  get latency() {
    if (!this.samples.length) return undefined
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]
    const rtts = this.samples.map((s) => s.rtt)
    const rtt = median(rtts)
    return { rtt: Math.round(rtt), jitter: Math.round(median(rtts.map((r) => Math.abs(r - rtt)))) }
  }

  reset() {
    this.samples = []
  }
}
