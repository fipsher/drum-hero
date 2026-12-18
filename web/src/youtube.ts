// A YouTube video as a song's music, through the official IFrame Player API. The video runs on its own clock,
// so it is steered toward the song clock: play, pause and seek when it drifts. Tempo follows via setPlaybackRate
// (YouTube keeps the pitch). Its rules: the player stays visible, at least 200×200, ads are not blocked.

/** Drift (s) tolerated before seeking: a seek stutters, so only fix what can be heard. */
export const DRIFT_S = 0.15

/** What to do with the video. `target`: where it should be (s), null while the song is paused. */
export function steer(target: number | null, video: number, playing: boolean): { seek?: number; play?: boolean } {
  if (target === null) return playing ? { play: false } : {}
  if (target < 0) return playing || video > DRIFT_S ? { seek: 0, play: false } : {} // count-in before the video starts
  return {
    ...(Math.abs(video - target) > DRIFT_S ? { seek: target } : {}),
    ...(playing ? {} : { play: true }),
  }
}

type Player = {
  playVideo(): void
  pauseVideo(): void
  seekTo(s: number, allowSeekAhead: boolean): void
  getCurrentTime(): number
  getPlayerState(): number
  setPlaybackRate(rate: number): void
  getPlaybackRate(): number
  destroy(): void
}
type YT = { Player: new (el: HTMLElement, opts: object) => Player }
declare global {
  interface Window { YT?: YT; onYouTubeIframeAPIReady?: () => void }
}

let api: Promise<YT> | undefined
function loadApi() {
  api ??= new Promise<YT>((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT)
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!)
    const s = document.createElement('script')
    s.src = 'https://www.youtube.com/iframe_api'
    s.onerror = () => ((api = undefined), reject(new Error('YouTube unreachable')))
    document.head.append(s)
  })
  return api
}

const PLAYING = 1
const BUFFERING = 3

export class VideoMusic {
  /** True once the player can play; false if YouTube can't be reached or the video can't be embedded. */
  readonly ready: Promise<boolean>
  /** False when YouTube can't play at the song's tempo: then the video stays paused rather than drift. */
  rateOk = true
  private player?: Player
  private rate = 1
  private rateAt = 0
  private nextCheck = 0
  private following = false

  constructor(el: HTMLElement, id: string) {
    this.ready = loadApi().then(
      (yt) =>
        new Promise<boolean>((resolve) => {
          this.player = new yt.Player(el, {
            width: 200,
            height: 200,
            videoId: id,
            playerVars: { playsinline: 1, rel: 0, disablekb: 1, origin: location.origin },
            events: { onReady: () => resolve(true), onError: () => resolve(false) },
          })
        }),
      () => false,
    )
  }

  /** Call inside the Start tap: iOS only lets a video start with sound from a user gesture. */
  unlock() {
    this.player?.playVideo()
    this.nextCheck = 0
  }

  /** Every frame. `target`: where the video should be (s), or null while the song is paused. */
  follow(target: number | null, rate: number) {
    const p = this.player
    if (!p?.getPlayerState) return // not ready yet
    const now = performance.now()
    if (rate !== this.rate) {
      p.setPlaybackRate(rate)
      this.rate = rate
      this.rateAt = now
      this.nextCheck = 0
    }
    // The player's getters update asynchronously: judge the new rate a moment after setting it.
    if (now - this.rateAt > 800) this.rateOk = Math.abs(p.getPlaybackRate() - rate) < 0.01
    const playing = [PLAYING, BUFFERING].includes(p.getPlayerState())
    if (target === null || !this.rateOk) {
      // Pause once, when the song stops: after that the player is free, e.g. to find where the drums start.
      if (this.following && playing) p.pauseVideo()
      this.following = false
      return
    }
    if (!this.following) this.nextCheck = 0 // song (re)started: put the video in place at once
    this.following = true
    if (now < this.nextCheck) return
    const s = steer(target, p.getCurrentTime(), playing)
    if (s.seek !== undefined) p.seekTo(s.seek, true)
    if (s.play === true) p.playVideo()
    else if (s.play === false) p.pauseVideo()
    this.nextCheck = now + (s.seek !== undefined ? 1500 : 500) // a seek needs time to buffer before it can be judged
  }

  /** Where the video is now (s). */
  time() {
    return this.player?.getCurrentTime?.() ?? 0
  }

  destroy() {
    this.player?.destroy?.()
  }
}
