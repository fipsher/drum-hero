// Calibration, 3 steps. Sound: hit along with clicks → input + sound delay (the judging offset).
// Screen: hit as silent notes cross the line → that plus screen delay; the difference is how far ahead notes are drawn.

import { audibleTimeAt, audio, click, unlockAudio } from '../audio'
import { DEMO_SONGS, PAD_COLOR, type Note, type Pad } from '../chart'
import { measure, offsets } from '../calibrate'
import { padIcon } from '../icons'
import { kitLatency } from '../kit'
import { Highway, bindPads, offsetMs, setOffsetMs, setVisualMs, signed, visualMs } from '../stage'

const BPM = 90
const BEAT = 60000 / BPM
const COUNT_IN = 4 // clicks / notes before the 16 that count
const TARGETS = 16
const MAX_MS = BEAT / 2 // a hit belongs to the nearest target within half a beat

type Result = { delay: number; spread: number }
const quality = (r: Result) => (r.spread <= 10 ? 'good' : r.spread <= 20 ? 'ok' : 'uneven, try again')

export function calibrateScreen(root: HTMLElement) {
  let step = 1
  let sound: Result | undefined
  let screenRaw: Result | undefined
  let sound0 = offsetMs()
  let screenMs = visualMs()
  let running: 'sound' | 'screen' | undefined
  let hits: number[] = []
  let targets: number[] = []
  let startAt = 0 // sound: context s of the first click; screen: performance.now() of time 0
  let raf = 0

  const notes: Note[] = Array.from({ length: COUNT_IN + TARGETS }, (_, i) => ({ time: (i + 1) * BEAT, pad: 'snare' as Pad }))
  const hitNotes: ({ kind: 'perfect'; index: number; pad: Pad; offset: number } | undefined)[] = []

  root.innerHTML = `
    <div class="screen calibrate">
      <header class="play-head">
        <a class="icon-btn" href="#/setup" aria-label="Back">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></a>
        <div class="play-title"><b class="calib-title">Calibrate</b><span>Saved for this device</span></div>
      </header>
      <nav class="steps" aria-label="Steps"></nav>
      <section class="calib-body"></section>
    </div>`
  const screen = root.querySelector<HTMLElement>('.calibrate')!
  const body = screen.querySelector<HTMLElement>('.calib-body')!

  const stepsNav = () =>
    (screen.querySelector('.steps')!.innerHTML = ['Sound', 'Screen', 'Check']
      .map((n, i) => {
        const k = i + 1
        const done = k === 1 ? !!sound : k === 2 ? !!screenRaw : false
        return `<button data-step="${k}"${k === step ? ' aria-current="step"' : ''}><span class="dot${done ? ' done' : ''}">${done ? '✓' : k}</span>${n}</button>`
      })
      .join(''))

  const padButton = `<button class="calib-pad" data-pad="snare" aria-label="Snare" style="color:${PAD_COLOR.snare}">${padIcon('snare', 32)}<span>Tap here, hit the snare, or press D</span></button>`

  function render() {
    cancelAnimationFrame(raf)
    running = undefined
    stepsNav()
    if (step === 1) {
      body.innerHTML = `
        <h2>Hit the snare on every click</h2>
        <p>${COUNT_IN} clicks to count in, then ${TARGETS} at ${BPM} BPM. This measures the delay from your hit to the game, plus the speaker.</p>
        <div class="beats">${Array.from({ length: TARGETS }, () => '<span></span>').join('')}</div>
        <div class="result">${sound ? `<b>${signed(sound.delay)} ms</b><span>spread ±${sound.spread} ms · ${quality(sound)}</span>` : '<span>Not measured yet</span>'}</div>
        ${padButton}
        <div class="calib-actions">
          <button class="btn" data-act="run">${sound ? 'Redo' : 'Start'}</button>
          <button class="btn btn-primary" data-act="next"${sound ? '' : ' disabled'}>Next: screen</button>
        </div>`
    } else if (step === 2) {
      body.innerHTML = `
        <h2>Hit the snare when the note reaches the line</h2>
        <p>No sound. Watch only. This measures how late the screen shows the notes.</p>
        <div class="highway calib-highway"><canvas></canvas><div class="badge" hidden></div></div>
        <div class="result stepper-result">
          <span class="result-head"><span>Screen delay</span><span>${screenRaw ? `spread ±${screenRaw.spread} ms · ${quality(screenRaw)}` : 'not measured yet'}</span></span>
          <span class="stepper">
            <button data-act="minus" aria-label="2 ms less">−</button>
            <b>${signed(screenMs)} ms</b>
            <button data-act="plus" aria-label="2 ms more">+</button>
          </span>
          <small>${screenRaw ? `Measured ${signed(screenRaw.delay - soundDelay())} ms. ` : ''}Use − / + only if notes still look off.</small>
        </div>
        ${padButton}
        <div class="calib-actions">
          <button class="btn" data-act="run">${screenRaw ? 'Redo' : 'Start'}</button>
          <button class="btn btn-primary" data-act="next">Next: check</button>
        </div>`
      drawScreen(0)
    } else {
      body.innerHTML = `
        <h2>All set</h2>
        <div class="card check">
          <div><span>Sound delay</span><b>${signed(soundDelay())} ms</b></div>
          <div><span>Screen delay</span><b>${signed(screenMs)} ms</b></div>
          ${kitLatency() ? `<div><span>Wi-Fi round trip</span><b>${kitLatency()!.rtt} ms ±${kitLatency()!.jitter}</b></div>` : ''}
        </div>
        <p>Sound delay moves when your hits are judged; screen delay draws notes earlier so they reach the line on the beat.
        Wi-Fi delay is measured and removed automatically: kit hits are judged at the moment the Mac received them.
        Over 30 ms round trip, move closer to the router.</p>
        <div class="calib-actions column">
          <a class="btn" href="#/play/${DEMO_SONGS[0].id}" data-act="save">Save and test with a song</a>
          <a class="btn btn-primary" href="#/setup" data-act="save">Save</a>
        </div>`
    }
  }

  const soundDelay = () => sound?.delay ?? sound0
  const $ = (sel: string) => body.querySelector<HTMLElement>(sel)

  function runSound() {
    const a = audio()
    hits = []
    startAt = a.currentTime + 0.3
    targets = Array.from({ length: TARGETS }, (_, i) => startAt + ((i + COUNT_IN) * BEAT) / 1000)
    for (let i = 0; i < COUNT_IN + TARGETS; i++) click(startAt + (i * BEAT) / 1000, i < COUNT_IN || (i - COUNT_IN) % 4 === 0)
    running = 'sound'
    $('[data-act="run"]')!.setAttribute('disabled', '')
    const cells = [...body.querySelectorAll<HTMLElement>('.beats span')]
    const tick = () => {
      const now = a.currentTime
      const beat = Math.floor((now - startAt) / (BEAT / 1000)) - COUNT_IN
      cells.forEach((c, i) => c.classList.toggle('on', i <= beat))
      if (now < targets.at(-1)! + 0.5) return void (raf = requestAnimationFrame(tick))
      const r = measure(offsets(hits, targets.map((t) => t * 1000), MAX_MS))
      if (r) sound = r
      render()
      if (!r) $('.result')!.innerHTML = '<span>Too few hits to measure. Try again.</span>'
    }
    raf = requestAnimationFrame(tick)
  }

  function drawScreen(t: number) {
    const canvas = body.querySelector<HTMLCanvasElement>('canvas')
    if (canvas) new Highway(canvas, BPM).draw(t, notes, hitNotes)
  }

  function runScreen() {
    hits = []
    hitNotes.length = 0
    startAt = performance.now() + 300
    running = 'screen'
    $('[data-act="run"]')!.setAttribute('disabled', '')
    const canvas = body.querySelector<HTMLCanvasElement>('canvas')!
    const highway = new Highway(canvas, BPM)
    const end = notes.at(-1)!.time + 600
    const tick = () => {
      const t = performance.now() - startAt
      highway.draw(t, notes, hitNotes)
      if (t < end) return void (raf = requestAnimationFrame(tick))
      const r = measure(offsets(hits, notes.slice(COUNT_IN).map((n) => n.time), MAX_MS))
      if (r) (screenRaw = r), (screenMs = r.delay - soundDelay())
      render()
      if (!r) $('.result small')!.textContent = 'Too few hits to measure. Try again.'
    }
    raf = requestAnimationFrame(tick)
  }

  function onHit(_pad: Pad, perf: number) {
    if (running === 'sound') hits.push(audibleTimeAt(perf) * 1000)
    else if (running === 'screen') {
      const t = perf - startAt
      hits.push(t)
      const i = notes.findIndex((n, k) => !hitNotes[k] && Math.abs(n.time - t) <= MAX_MS)
      if (i >= 0) hitNotes[i] = { kind: 'perfect', index: i, pad: 'snare', offset: 0 }
    }
  }

  const unbind = bindPads(screen, { onHit, active: () => !!running, onEscape: () => (location.hash = '#/setup') })
  screen.addEventListener('click', (e) => {
    const el = e.target as HTMLElement
    const k = el.closest<HTMLElement>('[data-step]')?.dataset.step
    const act = el.closest<HTMLElement>('[data-act]')?.dataset.act
    if (k) (step = Number(k)), render()
    else if (act === 'run') step === 1 ? void unlockAudio().then(runSound) : runScreen()
    else if (act === 'next') step++, render()
    else if (act === 'minus' || act === 'plus') {
      screenMs += act === 'plus' ? 2 : -2
      render()
    } else if (act === 'save') {
      setOffsetMs((sound0 = soundDelay()))
      setVisualMs(screenMs)
      if (el.closest('[href^="#/play"]')) void unlockAudio() // inside the tap, for the song's audio
    }
  })

  render()
  return () => {
    cancelAnimationFrame(raf)
    unbind()
  }
}
