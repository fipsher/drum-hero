// Song clock on the AudioContext, with tempo (rate), pause and the metronome. Shared by Play and Practice.

import { audibleTimeAt, audio, click } from './audio'

export const TEMPO_STEPS = [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.2]

/** Next tempo step up (+1) or down (−1), or undefined at either end. */
export const stepTempo = (rate: number, dir: number): number | undefined => TEMPO_STEPS[TEMPO_STEPS.indexOf(rate) + dir]

export class SongClock {
  rate = 1
  running = false
  // chart ms = anchorMs + (audible context time − anchorCtx) × 1000 × rate
  private anchorCtx = 0
  private anchorMs = 0
  private pausedAudible = 0
  private frozenMs = 0
  private nextBeat = 0
  private readonly beat: number

  constructor(bpm: number) {
    this.beat = 60000 / bpm
  }

  /** Chart ms at performance time `perf`; frozen while paused. */
  at(perf = performance.now()) {
    return this.running ? this.anchorMs + (audibleTimeAt(perf) - this.anchorCtx) * 1000 * this.rate : this.frozenMs
  }

  /** Runs from chart time `ms`, audible a moment from now. */
  startFrom(ms: number) {
    this.anchorMs = this.frozenMs = ms
    this.anchorCtx = audio().currentTime + 0.15
    this.nextBeat = Math.ceil(ms / this.beat)
    this.running = true
    void audio().resume()
  }

  pause() {
    if (!this.running) return
    const now = performance.now()
    this.frozenMs = this.at(now)
    this.pausedAudible = audibleTimeAt(now)
    this.running = false
    void audio().suspend() // stops the context clock too, so the song resumes exactly where it stopped
  }

  resume() {
    if (this.running) return
    this.running = true
    void audio().resume()
  }

  /** Changes tempo without moving the song: time from here on runs at the new rate. */
  setRate(rate: number) {
    if (this.running) {
      const now = performance.now()
      this.anchorMs = this.at(now)
      this.anchorCtx = audibleTimeAt(now)
    } else {
      this.anchorMs = this.frozenMs
      this.anchorCtx = this.pausedAudible
    }
    this.rate = rate
    this.nextBeat = Math.ceil(this.anchorMs / this.beat)
  }

  /** Schedules metronome clicks a little ahead, up to chart time `untilMs`. Call every frame while running. */
  tickMetronome(nowMs: number, untilMs: number, on: boolean) {
    for (; this.nextBeat * this.beat < Math.min(nowMs + 150 * this.rate, untilMs); this.nextBeat++) {
      const ms = this.nextBeat * this.beat
      if (on && ms >= nowMs - 20) click(this.anchorCtx + (ms - this.anchorMs) / this.rate / 1000, this.nextBeat % 4 === 0)
    }
  }
}
