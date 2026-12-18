# Drum sounds on the phone / laptop

Hitting a pad on the kit plays a drum sound from the device showing the game (phone, tablet or the Mac window).

## Scope

- Every kit hit the Mac sends plays a sound, on every screen (Setup included, to try presets). Taps and keys stay silent.
- Per device: on/off, volume and preset, in `localStorage` (`dh.sound.on`, `dh.sound.volume`, `dh.sound.preset`), like calibration. Default: on, 80 %, Acoustic.
- Presets are synthesized in Web Audio (original, no files, work on GitHub Pages): Acoustic, Rock room, 808, Electronic, Jazz, Metal, Funk, Lo-fi.
  A preset is data (one recipe per voice).
- One recorded preset, "Rusty (recorded)": 12 CC0 one-shots from Karoryfer's Big Rusty Drums in `web/public/kits/big-rusty/`
  (FLAC, mono, ~0.5 MB; source and processing in its README). Fetched and decoded when the preset is chosen; plays the Acoustic synth until then or for any file that fails.

## Sound engine (`web/src/drums.ts`)

- Voices: kick, snare, rim, hh closed / open / pedal, tom 1–3, crash, ride, bell.
- `voiceFor(pad, note)`: the TD-1 default note picks the articulation (40 rim, 46 open hh, 44 pedal hh, 53 bell) when that note's default pad matches the pad the Mac sent; otherwise the pad's plain voice (the module may be remapped).
- `velocityGain(v)`: 0–127 → loudness, curved so ghost notes are clearly quieter; never fully silent.
- A closed or pedal hi-hat chokes a ringing open hi-hat.
- Recipe = optional pitched tone (sweep + decay), filtered noise and "metal" (six detuned squares, for cymbals), all through one master gain on the shared AudioContext (`audio.ts`).
- A hit plays at `currentTime` in the WebSocket callback: nothing scheduled ahead, no batching.
- iOS only starts audio after a tap: any tap resumes the AudioContext (`main.ts`).

## Kit hits (`kit.ts`)

Hit listeners also get `note` and `velocity` from the hit message (already in protocol.md); no protocol change.

## Setup

"Drum sounds · this device" card: On/Off switch, volume slider, preset pills. Tapping a preset selects it and plays a one-bar groove.

## Latency

Phone: Wi-Fi delay + iOS output delay (≈20–60 ms). Mac window: ≈10 ms. Bluetooth headphones add 150 ms+. The module's headphone out stays the fastest.

## Tests (Vitest)

`voiceFor`, `velocityGain`, `chokes`.
