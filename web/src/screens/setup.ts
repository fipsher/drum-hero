// Setup: calibration values for this device and the pad legend (icon, name, MIDI notes).

import { NOTE_TO_PAD, PAD_COLOR, PAD_NAME, type Pad } from '../chart'
import { padIcon } from '../icons'
import { isKitConnected, onKitStatus } from '../kit'
import { tabBar } from '../nav'
import { getJson } from '../api'
import { currentPreset, playVoice, PRESETS, previewPreset, velocityGain, type Voice, setPreset, setSoundOn, setSoundVolume, soundOn, soundVolume, unlockDrums } from '../drums'
import { latencyText, offsetMs, signed, visualMs } from '../stage'

const PADS: Pad[] = ['kick', 'snare', 'hh', 't1', 't2', 't3', 'crash', 'ride']
/** Recorded kits under CC BY 4.0 must be credited; the rest are CC0 / public domain. Sources: docs/drum-kits.md. */
const CREDITS = 'Recorded kits from SFZ Instruments. Naked Drums by Wilkinson Audio and MuldjordKit by Lars Muldjord (DrumGizmo), CC BY 4.0; the others CC0 / public domain.'

/** Each pad's sounds, to hear them one by one with the chosen preset. */
const PAD_SOUNDS: Record<Pad, [Voice, string][]> = {
  kick: [['kick', 'Kick']], snare: [['snare', 'Center'], ['rim', 'Rim']], hh: [['hhClosed', 'Closed'], ['hhOpen', 'Open'], ['hhPedal', 'Pedal']],
  t1: [['t1', 'Tom 1']], t2: [['t2', 'Tom 2']], t3: [['t3', 'Tom 3']], crash: [['crash', 'Crash']], ride: [['ride', 'Bow'], ['bell', 'Bell']],
}
const notesOf = (map: Record<string, string>, p: Pad) => Object.entries(map).filter(([, pad]) => pad === p).map(([n]) => n).join(' · ') || '—'

export function setupScreen(root: HTMLElement) {
  const calibrated = localStorage.getItem('dh.visualMs') !== null
  root.innerHTML = `
    <div class="screen library setup">
      <header class="lib-head">
        <h1>Setup</h1>
        <span class="chip" role="status" id="kit"></span>
      </header>
      <div class="setup-scroll">
        <a class="card calib-card" href="#/calibrate">
          <span class="card-head"><span class="label">Calibration · this device</span><span class="calib-go">${calibrated ? 'Redo' : 'Start'} ›</span></span>
          <span class="calib-values">
            <span><small>Sound delay</small><b>${signed(offsetMs())} ms</b></span>
            <span><small>Screen delay</small><b>${signed(visualMs())} ms</b></span>
          </span>
          ${calibrated ? '' : '<span class="calib-hint">Not calibrated yet: hits may be judged early or late. Takes about a minute.</span>'}
        </a>
        <div class="card sound-card">
          <span class="card-head"><span class="label">Drum sounds · this device</span>
            <button class="btn switch" id="sound-on" aria-pressed="${soundOn()}">${soundOn() ? 'On' : 'Off'}</button></span>
          <label class="sound-volume"><small>Volume</small><input type="range" id="sound-volume" min="0" max="1" step="0.05" value="${soundVolume()}"></label>
          <div class="sound-presets">
            ${[['Synth', PRESETS.filter((p) => !p.samples)], ['Recorded', PRESETS.filter((p) => p.samples)]].map(([label, list]) => `<small>${label}</small>
              <div>${(list as typeof PRESETS).map((p) => `<button class="pill" data-preset="${p.id}" aria-pressed="${p.id === currentPreset().id}">${p.name}</button>`).join('')}</div>`).join('')}
          </div>
          <span class="sound-hint">Every pad you hit plays from this device. Tap a kit to hear it, or play each sound under Pads. Wired headphones or speakers: Bluetooth adds a long delay.</span>
          <span class="sound-hint sound-credits">${CREDITS}</span>
        </div>
        <section>
          <h2 class="label">Pads</h2>
          <p class="pads-note" id="pads-note"></p>
          <ul class="pad-legend"></ul>
        </section>
      </div>
      ${tabBar('setup')}
    </div>`
  const kit = root.querySelector<HTMLElement>('#kit')!
  const showKit = (on: boolean) => {
    kit.className = `chip ${on ? 'chip-ok' : 'chip-warn'}`
    kit.innerHTML = `<span class="dot"></span>${on ? `Mac connected${latencyText() ? ` · ${latencyText()}` : ''}` : 'No Mac'}`
  }
  const showPads = (map: Record<string, string>, fromMac: boolean) => {
    root.querySelector('#pads-note')!.textContent = `Same icon and color everywhere: lane, hit line, results. ${
      fromMac ? 'MIDI notes from the Mac (edit docs/padmap.json in its data folder).' : 'MIDI notes are the TD-1 defaults.'
    }`
    root.querySelector('.pad-legend')!.innerHTML = PADS.map(
      (p) => `<li><span style="color:${PAD_COLOR[p]}">${padIcon(p, 30)}</span><span class="pad-name"><b>${PAD_NAME[p]}</b><small>MIDI ${notesOf(map, p)}</small></span>
        <span class="pad-sounds">${PAD_SOUNDS[p].map(([v, label]) => `<button class="pill" data-voice="${v}" aria-label="Play ${PAD_NAME[p]} ${label}">▶ ${label}</button>`).join('')}</span></li>`,
    ).join('')
  }
  const onBtn = root.querySelector<HTMLButtonElement>('#sound-on')!
  onBtn.addEventListener('click', () => {
    setSoundOn(!soundOn())
    onBtn.setAttribute('aria-pressed', String(soundOn()))
    onBtn.textContent = soundOn() ? 'On' : 'Off'
  })
  root.querySelector<HTMLInputElement>('#sound-volume')!.addEventListener('input', (e) => setSoundVolume(Number((e.target as HTMLInputElement).value)))
  root.querySelector('.sound-presets')!.addEventListener('click', (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-preset]')?.dataset.preset
    if (!id) return
    setPreset(id)
    root.querySelectorAll('[data-preset]').forEach((b) => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.preset === id)))
    unlockDrums()
    void previewPreset()
  })
  root.querySelector('.pad-legend')!.addEventListener('click', (e) => {
    const voice = (e.target as HTMLElement).closest<HTMLElement>('[data-voice]')?.dataset.voice as Voice | undefined
    if (voice) unlockDrums(), playVoice(voice, velocityGain(100))
  })
  showPads(NOTE_TO_PAD, false)
  void getJson<Record<string, string>>('docs/padmap').then((map) => map && root.contains(kit) && showPads(map, true))
  const refresh = setInterval(() => showKit(isKitConnected()), 2000) // the round trip keeps changing
  showKit(isKitConnected())
  const off = onKitStatus(showKit)
  return () => {
    off()
    clearInterval(refresh)
  }
}
