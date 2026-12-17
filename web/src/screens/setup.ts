// Setup: calibration values for this device and the pad legend (icon, name, MIDI notes).

import { NOTE_TO_PAD, PAD_COLOR, PAD_NAME, type Pad } from '../chart'
import { padIcon } from '../icons'
import { isKitConnected, onKitStatus } from '../kit'
import { tabBar } from '../nav'
import { offsetMs, signed, visualMs } from '../stage'

const PADS: Pad[] = ['kick', 'snare', 'hh', 't1', 't2', 't3', 'crash', 'ride']
const notesOf = (p: Pad) => Object.entries(NOTE_TO_PAD).filter(([, pad]) => pad === p).map(([n]) => n).join(' · ')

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
        <section>
          <h2 class="label">Pads</h2>
          <p class="pads-note">Same icon and color everywhere: lane, hit line, results. MIDI notes are the TD-1 defaults.</p>
          <ul class="pad-legend">${PADS.map(
            (p) => `<li><span style="color:${PAD_COLOR[p]}">${padIcon(p, 30)}</span><b>${PAD_NAME[p]}</b><small>MIDI ${notesOf(p)}</small></li>`,
          ).join('')}</ul>
        </section>
      </div>
      ${tabBar('setup')}
    </div>`
  const kit = root.querySelector<HTMLElement>('#kit')!
  const showKit = (on: boolean) => {
    kit.className = `chip ${on ? 'chip-ok' : 'chip-warn'}`
    kit.innerHTML = `<span class="dot"></span>${on ? 'Mac connected' : 'No Mac'}`
  }
  showKit(isKitConnected())
  const off = onKitStatus(showKit)
  return () => void off()
}
