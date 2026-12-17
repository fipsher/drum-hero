// One AudioContext for the app. Its clock is the song clock, so the metronome and the highway can't drift apart.

let ctx: AudioContext | undefined

export function audio() {
  ctx ??= new AudioContext({ latencyHint: 'interactive' })
  return ctx
}

/** iOS only starts audio inside a user gesture: call this from a tap handler. */
export function unlockAudio() {
  return audio().resume()
}

/** AudioContext time (s) of what is audible at `perf` (a performance.now() / event.timeStamp value). */
export function audibleTimeAt(perf: number) {
  const a = audio()
  const ts = a.getOutputTimestamp?.()
  // Nothing is audible before it is rendered, so cap at currentTime: right after a resume the
  // timestamp is still from before the pause and would jump the song ahead by the pause length.
  if (ts?.performanceTime && ts.contextTime !== undefined)
    return Math.min(ts.contextTime + (perf - ts.performanceTime) / 1000, a.currentTime)
  return a.currentTime
}

/** A short metronome click at context time `when` (s). */
export function click(when: number, accent: boolean) {
  const a = audio()
  const osc = a.createOscillator()
  const gain = a.createGain()
  osc.frequency.value = accent ? 1500 : 1000
  gain.gain.setValueAtTime(0.0001, when)
  gain.gain.exponentialRampToValueAtTime(accent ? 0.6 : 0.35, when + 0.002)
  gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.04)
  osc.connect(gain).connect(a.destination)
  osc.start(when)
  osc.stop(when + 0.05)
}

let track: { file: string; buffer: Promise<AudioBuffer | undefined> } | undefined

/** A song's audio from the Mac, decoded, or undefined if it can't be had. Keeps one: a 4-minute song is ~90 MB decoded. */
export function loadTrack(file: string) {
  if (track?.file !== file)
    track = {
      file,
      buffer: fetch(`./api/songs/audio/${encodeURIComponent(file)}`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((bytes) => audio().decodeAudioData(bytes))
        .catch(() => ((track = undefined), undefined)), // try again next time
    }
  return track.buffer
}
