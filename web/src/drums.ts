// Drum sounds: each kit hit plays a synthesized drum from this device (phone, tablet, Mac window).
// Own AudioContext: the song's context is the song clock and gets suspended on pause; drums must keep sounding.
// Spec: docs/superpowers/specs/2026-12-18-drum-sounds-design.md

import { NOTE_TO_PAD, type Pad } from './chart'

export const VOICES = ['kick', 'snare', 'rim', 'hhClosed', 'hhOpen', 'hhPedal', 't1', 't2', 't3', 'crash', 'ride', 'bell'] as const
export type Voice = (typeof VOICES)[number]

/** Pitched oscillator: frequency sweeps `from` → `to` over `sweep` s, level decays to silence over `decay` s. */
type Tone = { from: number; to?: number; sweep?: number; decay: number; gain: number; wave?: OscillatorType }
/** Filtered white noise. */
type Noise = { filter: BiquadFilterType; freq: number; q?: number; decay: number; gain: number }
/** Six detuned squares through a high-pass: the classic drum-machine cymbal. `scale` shifts the pitch, `lp` dulls it. */
type Metal = { hp: number; lp?: number; decay: number; gain: number; scale?: number }
type Recipe = { tones?: Tone[]; noise?: Noise[]; metal?: Metal }
/** `voices`: the synth recipes. `samples`: a recorded kit in public/kits/<samples>/<voice>.flac, played instead once loaded. */
export type Preset = { id: string; name: string; voices: Record<Voice, Recipe>; samples?: string; missing?: Voice[] }

// TD-1 default notes → articulation (edges: hi-hat 22 closed / 26 open, crash 55, ride 59). Used only when the Mac's pad agrees with the note's default pad.
const NOTE_VOICE: Record<number, Voice> = {
  36: 'kick', 38: 'snare', 40: 'rim', 48: 't1', 45: 't2', 43: 't3',
  42: 'hhClosed', 46: 'hhOpen', 44: 'hhPedal', 22: 'hhClosed', 26: 'hhOpen', 49: 'crash', 55: 'crash', 51: 'ride', 59: 'ride', 53: 'bell',
}
const PAD_VOICE: Record<Pad, Voice> = { kick: 'kick', snare: 'snare', hh: 'hhClosed', t1: 't1', t2: 't2', t3: 't3', crash: 'crash', ride: 'ride' }

/** Which sound a hit makes. The module may be remapped, so a note only picks the articulation if it still means this pad. */
export function voiceFor(pad: Pad, note: number): Voice {
  const v = NOTE_VOICE[note]
  return v && NOTE_TO_PAD[note] === pad ? v : PAD_VOICE[pad]
}

/** MIDI velocity → loudness 0..1: curved so ghost notes are clearly quieter, never silent. */
export function velocityGain(velocity: number) {
  const v = Math.min(Math.max(velocity, 0), 127) / 127
  return 0.04 + 0.96 * v ** 1.6
}

/** A closed or pedal hi-hat stops a ringing open one. */
export const chokes = (v: Voice) => v === 'hhClosed' || v === 'hhPedal'

// --- Presets: original synthesized kits. A sample kit can be added later as another preset.

const tom = (from: number, decay: number, gain = 0.8, wave: OscillatorType = 'sine'): Recipe => ({
  tones: [{ from, to: from * 0.72, sweep: 0.12, decay, gain, wave }],
  noise: [{ filter: 'lowpass', freq: 2000, decay: 0.03, gain: 0.15 }],
})

export const PRESETS: Preset[] = [
  {
    id: 'acoustic',
    name: 'Acoustic',
    voices: {
      kick: { tones: [{ from: 140, to: 52, sweep: 0.06, decay: 0.45, gain: 1 }], noise: [{ filter: 'lowpass', freq: 2500, decay: 0.02, gain: 0.35 }] },
      snare: {
        tones: [{ from: 240, to: 180, sweep: 0.03, decay: 0.12, gain: 0.5, wave: 'triangle' }],
        noise: [{ filter: 'bandpass', freq: 3000, q: 0.7, decay: 0.22, gain: 0.8 }],
      },
      rim: {
        tones: [{ from: 1800, to: 1600, sweep: 0.01, decay: 0.04, gain: 0.25, wave: 'square' }, { from: 420, to: 380, decay: 0.06, gain: 0.4, wave: 'triangle' }],
        noise: [{ filter: 'highpass', freq: 3000, decay: 0.05, gain: 0.5 }],
      },
      hhClosed: { metal: { hp: 7000, decay: 0.06, gain: 0.5 }, noise: [{ filter: 'highpass', freq: 9000, decay: 0.04, gain: 0.2 }] },
      hhOpen: { metal: { hp: 6500, decay: 0.5, gain: 0.45 }, noise: [{ filter: 'highpass', freq: 8000, decay: 0.4, gain: 0.15 }] },
      hhPedal: { metal: { hp: 7000, decay: 0.05, gain: 0.3 } },
      t1: tom(260, 0.5),
      t2: tom(200, 0.55),
      t3: tom(140, 0.65),
      crash: { metal: { hp: 4000, decay: 1.6, gain: 0.35, scale: 0.8 }, noise: [{ filter: 'highpass', freq: 5000, decay: 1.4, gain: 0.3 }] },
      ride: { metal: { hp: 5000, decay: 1.2, gain: 0.22, scale: 1.3 }, noise: [{ filter: 'bandpass', freq: 6000, q: 1, decay: 0.9, gain: 0.1 }] },
      bell: {
        tones: [{ from: 900, decay: 0.9, gain: 0.25, wave: 'triangle' }, { from: 1350, decay: 0.7, gain: 0.12 }],
        metal: { hp: 4000, decay: 0.8, gain: 0.2, scale: 1.2 },
      },
    },
  },
  {
    id: 'rock',
    name: 'Rock room',
    voices: {
      kick: { tones: [{ from: 110, to: 45, sweep: 0.08, decay: 0.6, gain: 1 }], noise: [{ filter: 'lowpass', freq: 1500, decay: 0.03, gain: 0.4 }] },
      snare: {
        tones: [{ from: 190, to: 150, sweep: 0.04, decay: 0.2, gain: 0.6, wave: 'triangle' }],
        noise: [{ filter: 'bandpass', freq: 2200, q: 0.5, decay: 0.38, gain: 0.85 }],
      },
      rim: {
        tones: [{ from: 1500, to: 1300, sweep: 0.01, decay: 0.05, gain: 0.25, wave: 'square' }, { from: 350, to: 320, decay: 0.08, gain: 0.45, wave: 'triangle' }],
        noise: [{ filter: 'highpass', freq: 2500, decay: 0.07, gain: 0.5 }],
      },
      hhClosed: { metal: { hp: 6500, decay: 0.08, gain: 0.5 }, noise: [{ filter: 'highpass', freq: 8000, decay: 0.06, gain: 0.2 }] },
      hhOpen: { metal: { hp: 6000, decay: 0.7, gain: 0.45 }, noise: [{ filter: 'highpass', freq: 7000, decay: 0.6, gain: 0.18 }] },
      hhPedal: { metal: { hp: 6500, decay: 0.06, gain: 0.3 } },
      t1: tom(220, 0.75, 0.9),
      t2: tom(165, 0.85, 0.9),
      t3: tom(115, 1.0, 0.9),
      crash: { metal: { hp: 3500, decay: 2.2, gain: 0.35, scale: 0.75 }, noise: [{ filter: 'highpass', freq: 4500, decay: 2.0, gain: 0.32 }] },
      ride: { metal: { hp: 4500, decay: 1.6, gain: 0.22, scale: 1.2 }, noise: [{ filter: 'bandpass', freq: 5500, q: 1, decay: 1.2, gain: 0.12 }] },
      bell: {
        tones: [{ from: 820, decay: 1.1, gain: 0.25, wave: 'triangle' }, { from: 1230, decay: 0.8, gain: 0.12 }],
        metal: { hp: 3500, decay: 1.0, gain: 0.2, scale: 1.1 },
      },
    },
  },
  {
    id: '808',
    name: '808',
    voices: {
      kick: { tones: [{ from: 65, to: 48, sweep: 0.08, decay: 1.1, gain: 1 }] },
      snare: {
        tones: [{ from: 190, to: 180, decay: 0.15, gain: 0.45 }, { from: 330, to: 320, decay: 0.1, gain: 0.3 }],
        noise: [{ filter: 'highpass', freq: 1800, decay: 0.2, gain: 0.6 }],
      },
      rim: { tones: [{ from: 1700, decay: 0.03, gain: 0.3, wave: 'square' }, { from: 480, decay: 0.03, gain: 0.3, wave: 'square' }] },
      hhClosed: { metal: { hp: 8000, decay: 0.045, gain: 0.55 } },
      hhOpen: { metal: { hp: 8000, decay: 0.35, gain: 0.5 } },
      hhPedal: { metal: { hp: 8000, decay: 0.03, gain: 0.35 } },
      t1: { tones: [{ from: 180, to: 130, sweep: 0.2, decay: 0.7, gain: 0.9 }] },
      t2: { tones: [{ from: 130, to: 95, sweep: 0.2, decay: 0.8, gain: 0.9 }] },
      t3: { tones: [{ from: 95, to: 70, sweep: 0.2, decay: 0.9, gain: 0.9 }] },
      crash: { metal: { hp: 5000, decay: 1.3, gain: 0.4 } },
      ride: { metal: { hp: 6000, decay: 0.9, gain: 0.3, scale: 1.4 } },
      bell: { tones: [{ from: 540, decay: 0.35, gain: 0.14, wave: 'square' }, { from: 800, decay: 0.35, gain: 0.14, wave: 'square' }] }, // cowbell
    },
  },
  {
    id: 'electronic',
    name: 'Electronic',
    voices: {
      kick: { tones: [{ from: 180, to: 45, sweep: 0.04, decay: 0.3, gain: 1 }], noise: [{ filter: 'lowpass', freq: 6000, decay: 0.008, gain: 0.5 }] },
      snare: {
        tones: [{ from: 260, to: 200, sweep: 0.02, decay: 0.08, gain: 0.4, wave: 'triangle' }],
        noise: [{ filter: 'bandpass', freq: 3500, q: 0.9, decay: 0.14, gain: 0.95 }],
      },
      rim: { tones: [{ from: 2000, decay: 0.02, gain: 0.3 }], noise: [{ filter: 'highpass', freq: 5000, decay: 0.03, gain: 0.6 }] },
      hhClosed: { noise: [{ filter: 'highpass', freq: 9000, decay: 0.035, gain: 0.6 }] },
      hhOpen: { noise: [{ filter: 'highpass', freq: 8500, decay: 0.25, gain: 0.5 }] },
      hhPedal: { noise: [{ filter: 'highpass', freq: 9000, decay: 0.025, gain: 0.35 }] },
      t1: tom(300, 0.3, 0.8, 'triangle'),
      t2: tom(220, 0.32, 0.8, 'triangle'),
      t3: tom(160, 0.35, 0.8, 'triangle'),
      crash: { noise: [{ filter: 'highpass', freq: 3500, decay: 1.0, gain: 0.45 }] },
      ride: { noise: [{ filter: 'bandpass', freq: 8000, q: 2, decay: 0.6, gain: 0.3 }], metal: { hp: 7000, decay: 0.5, gain: 0.15 } },
      bell: { tones: [{ from: 1200, decay: 0.3, gain: 0.3 }, { from: 1800, decay: 0.25, gain: 0.15 }] },
    },
  },
  {
    id: 'jazz',
    name: 'Jazz',
    voices: {
      kick: { tones: [{ from: 90, to: 60, sweep: 0.05, decay: 0.5, gain: 0.75 }], noise: [{ filter: 'lowpass', freq: 800, decay: 0.02, gain: 0.25 }] },
      snare: {
        tones: [{ from: 280, to: 230, sweep: 0.03, decay: 0.1, gain: 0.35, wave: 'triangle' }],
        noise: [{ filter: 'bandpass', freq: 4000, q: 0.6, decay: 0.32, gain: 0.6 }],
      },
      rim: { tones: [{ from: 900, to: 850, decay: 0.04, gain: 0.45, wave: 'triangle' }], noise: [{ filter: 'bandpass', freq: 2500, decay: 0.03, gain: 0.3 }] }, // cross-stick
      hhClosed: { metal: { hp: 8000, decay: 0.07, gain: 0.4 } },
      hhOpen: { metal: { hp: 7500, decay: 0.6, gain: 0.4 } },
      hhPedal: { metal: { hp: 7000, decay: 0.04, gain: 0.35 } },
      t1: tom(330, 0.6, 0.7),
      t2: tom(250, 0.65, 0.7),
      t3: tom(180, 0.75, 0.7),
      crash: { metal: { hp: 3500, decay: 2.4, gain: 0.25, scale: 0.7 }, noise: [{ filter: 'highpass', freq: 4000, decay: 2.2, gain: 0.2 }] },
      ride: { metal: { hp: 4000, decay: 2.0, gain: 0.25, scale: 1.1 }, noise: [{ filter: 'bandpass', freq: 5000, q: 1.5, decay: 1.6, gain: 0.12 }] },
      bell: {
        tones: [{ from: 760, decay: 1.2, gain: 0.25, wave: 'triangle' }, { from: 1140, decay: 0.9, gain: 0.12 }],
        metal: { hp: 4000, decay: 1.0, gain: 0.2 },
      },
    },
  },
  {
    id: 'metal',
    name: 'Metal',
    voices: {
      kick: { tones: [{ from: 160, to: 55, sweep: 0.03, decay: 0.22, gain: 1 }], noise: [{ filter: 'highpass', freq: 3000, decay: 0.012, gain: 0.6 }] }, // beater click
      snare: {
        tones: [{ from: 220, to: 190, sweep: 0.02, decay: 0.1, gain: 0.55, wave: 'triangle' }],
        noise: [{ filter: 'highpass', freq: 2000, decay: 0.16, gain: 0.85 }],
      },
      rim: {
        tones: [{ from: 1900, to: 1700, sweep: 0.01, decay: 0.04, gain: 0.3, wave: 'square' }, { from: 450, to: 400, decay: 0.06, gain: 0.45, wave: 'triangle' }],
        noise: [{ filter: 'highpass', freq: 3500, decay: 0.05, gain: 0.55 }],
      },
      hhClosed: { metal: { hp: 7500, decay: 0.05, gain: 0.5 } },
      hhOpen: { metal: { hp: 7000, decay: 0.45, gain: 0.45 } },
      hhPedal: { metal: { hp: 7500, decay: 0.04, gain: 0.3 } },
      t1: { tones: [{ from: 200, to: 140, sweep: 0.08, decay: 0.55, gain: 1 }], noise: [{ filter: 'highpass', freq: 2500, decay: 0.015, gain: 0.35 }] },
      t2: { tones: [{ from: 150, to: 105, sweep: 0.08, decay: 0.6, gain: 1 }], noise: [{ filter: 'highpass', freq: 2500, decay: 0.015, gain: 0.35 }] },
      t3: { tones: [{ from: 100, to: 70, sweep: 0.08, decay: 0.7, gain: 1 }], noise: [{ filter: 'highpass', freq: 2500, decay: 0.015, gain: 0.35 }] },
      crash: { metal: { hp: 3000, decay: 1.8, gain: 0.4, scale: 0.7 }, noise: [{ filter: 'highpass', freq: 3500, decay: 1.6, gain: 0.35 }] },
      ride: { metal: { hp: 5000, decay: 1.2, gain: 0.25, scale: 1.3 }, noise: [{ filter: 'bandpass', freq: 6000, q: 1, decay: 0.9, gain: 0.1 }] },
      bell: {
        tones: [{ from: 950, decay: 0.9, gain: 0.3, wave: 'triangle' }, { from: 1425, decay: 0.7, gain: 0.15 }],
        metal: { hp: 4000, decay: 0.8, gain: 0.2, scale: 1.2 },
      },
    },
  },
  {
    id: 'funk',
    name: 'Funk',
    voices: {
      kick: { tones: [{ from: 130, to: 60, sweep: 0.04, decay: 0.25, gain: 1 }], noise: [{ filter: 'lowpass', freq: 3000, decay: 0.015, gain: 0.35 }] },
      snare: {
        tones: [{ from: 330, to: 260, sweep: 0.02, decay: 0.08, gain: 0.55, wave: 'triangle' }],
        noise: [{ filter: 'bandpass', freq: 4500, q: 0.8, decay: 0.13, gain: 0.9 }],
      },
      rim: {
        tones: [{ from: 2000, to: 1800, sweep: 0.01, decay: 0.03, gain: 0.3, wave: 'square' }, { from: 500, to: 450, decay: 0.05, gain: 0.4, wave: 'triangle' }],
        noise: [{ filter: 'highpass', freq: 3500, decay: 0.04, gain: 0.5 }],
      },
      hhClosed: { metal: { hp: 7500, decay: 0.04, gain: 0.5 }, noise: [{ filter: 'highpass', freq: 9000, decay: 0.03, gain: 0.2 }] },
      hhOpen: { metal: { hp: 7000, decay: 0.3, gain: 0.45 }, noise: [{ filter: 'highpass', freq: 8000, decay: 0.25, gain: 0.15 }] },
      hhPedal: { metal: { hp: 7500, decay: 0.035, gain: 0.3 } },
      t1: tom(280, 0.35),
      t2: tom(220, 0.4),
      t3: tom(170, 0.45),
      crash: { metal: { hp: 4000, decay: 1.1, gain: 0.35, scale: 0.85 }, noise: [{ filter: 'highpass', freq: 5000, decay: 1.0, gain: 0.3 }] },
      ride: { metal: { hp: 5000, decay: 0.9, gain: 0.22, scale: 1.3 }, noise: [{ filter: 'bandpass', freq: 6500, q: 1, decay: 0.7, gain: 0.1 }] },
      bell: {
        tones: [{ from: 1000, decay: 0.6, gain: 0.25, wave: 'triangle' }, { from: 1500, decay: 0.5, gain: 0.12 }],
        metal: { hp: 4000, decay: 0.6, gain: 0.2, scale: 1.2 },
      },
    },
  },
  {
    id: 'lofi',
    name: 'Lo-fi',
    voices: {
      kick: { tones: [{ from: 100, to: 50, sweep: 0.06, decay: 0.35, gain: 1 }], noise: [{ filter: 'lowpass', freq: 900, decay: 0.02, gain: 0.3 }] },
      snare: {
        tones: [{ from: 200, to: 170, sweep: 0.03, decay: 0.1, gain: 0.45, wave: 'triangle' }],
        noise: [{ filter: 'bandpass', freq: 1600, q: 0.8, decay: 0.2, gain: 0.9 }],
      },
      rim: { tones: [{ from: 700, to: 650, decay: 0.04, gain: 0.45, wave: 'triangle' }], noise: [{ filter: 'bandpass', freq: 2000, decay: 0.03, gain: 0.35 }] },
      hhClosed: { metal: { hp: 5000, lp: 7000, decay: 0.05, gain: 0.6 } },
      hhOpen: { metal: { hp: 5000, lp: 7000, decay: 0.35, gain: 0.55 } },
      hhPedal: { metal: { hp: 5000, lp: 7000, decay: 0.035, gain: 0.4 } },
      t1: tom(200, 0.4),
      t2: tom(150, 0.45),
      t3: tom(110, 0.5),
      crash: { metal: { hp: 3000, lp: 6000, decay: 1.0, gain: 0.4, scale: 0.8 }, noise: [{ filter: 'bandpass', freq: 3500, decay: 0.9, gain: 0.3 }] },
      ride: { metal: { hp: 3500, lp: 6500, decay: 0.9, gain: 0.3, scale: 1.2 } },
      bell: { tones: [{ from: 650, decay: 0.6, gain: 0.3, wave: 'triangle' }, { from: 975, decay: 0.4, gain: 0.12 }] },
    },
  },
]
// Recorded kits: public/kits/<id>/README.md has each one's source and license. Acoustic synth until loaded and for `missing` sounds.
const recorded = (id: string, name: string, missing?: Voice[]): Preset => ({ id, name, samples: id, missing, voices: PRESETS[0].voices })
PRESETS.push(
  recorded('big-rusty', 'Big Rusty'),
  recorded('sm', 'SM Drums'),
  recorded('virtuosity', 'Virtuosity'),
  recorded('unruly', 'Unruly'),
  recorded('swirly', 'Swirly', ['bell']),
  recorded('gogodze', 'Gogodze lo-fi', ['crash', 'ride', 'bell']),
  recorded('naked', 'Naked'),
  recorded('muldjord', 'Muldjord', ['rim', 'hhPedal']),
)

// --- Settings, per device (like calibration).

const read = (key: string) => localStorage.getItem(key)
export const soundOn = () => read('dh.sound.on') !== '0'
export const soundVolume = () => Number(read('dh.sound.volume') ?? 0.8)
export const currentPreset = () => PRESETS.find((p) => p.id === read('dh.sound.preset')) ?? PRESETS[0]

export function setSoundOn(on: boolean) {
  localStorage.setItem('dh.sound.on', on ? '1' : '0')
}
export function setSoundVolume(v: number) {
  localStorage.setItem('dh.sound.volume', String(v))
  if (master) master.gain.value = v * HEADROOM
}
export function setPreset(id: string) {
  localStorage.setItem('dh.sound.preset', id)
  void loadKit(currentPreset())
}

// --- Engine.

const HEADROOM = 0.5 // several voices at once must not clip; no compressor (its look-ahead adds delay)
const METAL_HZ = [205.3, 304.4, 369.6, 522.7, 540, 800]

let ctx: AudioContext | undefined
let master: GainNode | undefined
let noiseBuf: AudioBuffer | undefined
const ringing = new Set<GainNode>() // open hi-hats that a closed one can choke

function drumAudio() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' })
    master = ctx.createGain()
    master.gain.value = soundVolume() * HEADROOM
    master.connect(ctx.destination)
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const d = noiseBuf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    void loadKit(currentPreset())
  }
  return ctx
}

const kits = new Map<string, Promise<void>>()
const loaded = new Map<string, Partial<Record<Voice, AudioBuffer>>>()

/** Fetches and decodes a recorded kit once (~0.5 MB), before it is needed: never on the hit path. */
function loadKit(p: Preset) {
  if (!p.samples) return Promise.resolve()
  if (!kits.has(p.id)) {
    const one = (v: Voice) =>
      fetch(`./kits/${p.samples}/${v}.flac`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((bytes) => drumAudio().decodeAudioData(bytes))
        .then((buf) => [v, buf] as const, () => [v, undefined] as const) // a missing file falls back to synth
    kits.set(p.id, Promise.all(VOICES.filter((v) => !p.missing?.includes(v)).map(one)).then((e) => void loaded.set(p.id, Object.fromEntries(e))))
  }
  return kits.get(p.id)!
}

/** iOS only starts audio inside a user gesture: call from a tap or key handler. */
export function unlockDrums() {
  const a = drumAudio()
  if (a.state !== 'running') void a.resume()
}

/** Gain that rises in 1 ms (no click) and falls to silence over `decay` s. */
function envelope(a: AudioContext, t: number, peak: number, decay: number, out: AudioNode) {
  const g = a.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(peak, t + 0.001)
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay)
  g.connect(out)
  return g
}

/** Plays one voice of a preset at context time `when` (default now), at loudness `gain` 0..1. */
export function playVoice(voice: Voice, gain: number, when?: number, preset = currentPreset()) {
  const a = drumAudio()
  const t = when ?? a.currentTime
  const buf = preset.samples ? loaded.get(preset.id)?.[voice] : undefined
  const r: Recipe = buf ? {} : preset.voices[voice]
  if (chokes(voice)) {
    for (const g of ringing) g.gain.setTargetAtTime(0, t, 0.012)
    ringing.clear()
  }
  const out = a.createGain() // per hit, so a choke can silence it without touching the envelopes
  out.gain.value = gain
  out.connect(master!)
  let end = t
  if (buf) {
    const src = a.createBufferSource()
    src.buffer = buf
    src.connect(out)
    src.start(t)
    end = t + buf.duration
  }
  for (const tone of r.tones ?? []) {
    const osc = a.createOscillator()
    osc.type = tone.wave ?? 'sine'
    osc.frequency.setValueAtTime(tone.from, t)
    if (tone.to) osc.frequency.exponentialRampToValueAtTime(tone.to, t + (tone.sweep ?? 0.05))
    osc.connect(envelope(a, t, tone.gain, tone.decay, out))
    osc.start(t)
    osc.stop(t + tone.decay + 0.02)
    end = Math.max(end, t + tone.decay)
  }
  for (const n of r.noise ?? []) {
    const src = a.createBufferSource()
    src.buffer = noiseBuf!
    const f = a.createBiquadFilter()
    f.type = n.filter
    f.frequency.value = n.freq
    if (n.q) f.Q.value = n.q
    src.connect(f).connect(envelope(a, t, n.gain, n.decay, out))
    src.start(t, Math.random() * 1.5, n.decay + 0.02) // random offset: no two hits sound identical
    end = Math.max(end, t + n.decay)
  }
  if (r.metal) {
    const m = r.metal
    const hp = a.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = m.hp
    let last: AudioNode = hp
    if (m.lp) {
      const lp = a.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = m.lp
      last = hp.connect(lp)
    }
    last.connect(envelope(a, t, m.gain, m.decay, out))
    const mix = a.createGain()
    mix.gain.value = 3 / METAL_HZ.length // the high-pass leaves little of the squares: bring cymbals up to the drums
    mix.connect(hp)
    for (const hz of METAL_HZ) {
      const osc = a.createOscillator()
      osc.type = 'square'
      osc.frequency.value = hz * (m.scale ?? 1) * 2
      osc.connect(mix)
      osc.start(t)
      osc.stop(t + m.decay + 0.02)
    }
    end = Math.max(end, t + m.decay)
  }
  if (voice === 'hhOpen') {
    ringing.add(out)
    setTimeout(() => ringing.delete(out), (end - a.currentTime) * 1000 + 50)
  }
}

/** A kit hit: plays at once if sound is on for this device. */
export function playHit(pad: Pad, note: number, velocity: number) {
  if (!soundOn()) return
  const a = drumAudio()
  if (a.state !== 'running') return // iOS before the first tap: nothing to hear yet
  playVoice(voiceFor(pad, note), velocityGain(velocity))
}

/** One bar of groove and a crash, so a preset can be heard in Setup. */
export async function previewPreset(preset = currentPreset()) {
  await loadKit(preset)
  const a = drumAudio()
  const t0 = a.currentTime + 0.05
  const eighth = 60 / 110 / 2
  const steps: [number, Voice, number][] = []
  for (let i = 0; i < 8; i++) steps.push([i, 'hhClosed', i % 2 ? 0.5 : 0.8])
  steps.push([0, 'kick', 1], [3, 'kick', 0.8], [4, 'kick', 1], [2, 'snare', 0.9], [6, 'snare', 0.9], [5, 'snare', 0.25], [7, 't1', 0.8], [7.5, 't3', 0.9])
  steps.push([8, 'kick', 1], [8, 'crash', 0.9])
  for (const [step, voice, gain] of steps) playVoice(voice, gain, t0 + step * eighth, preset)
}
