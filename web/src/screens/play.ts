// Play: the note highway on a canvas, HUD and menus in DOM. Input from the kit (via the Mac), taps or keys.

import { audibleTimeAt, audio, click, unlockAudio } from '../audio'
import { LANES, LEAD_IN_BARS, PAD_COLOR, PAD_NAME, beatMs, chartLength, type Chart, type Pad } from '../chart'
import { padIcon } from '../icons'
import { Judge, type Judgment } from '../judge'
import { isKitConnected, onKitHit, onKitStatus } from '../kit'

const LOOKAHEAD_MS = 1800 // how long a note takes to fall from the top to the hit line
const KEYS: Record<string, Pad> = { a: 'hh', s: 'crash', d: 'snare', f: 't1', j: 't2', k: 't3', l: 'ride', ' ': 'kick' }
const KEY_OF: Record<string, string> = Object.fromEntries(Object.entries(KEYS).map(([k, p]) => [p, k === ' ' ? 'Space' : k.toUpperCase()]))
const JUDGE_COLOR = { perfect: '#7BE0A4', good: '#8FB8FF', miss: '#FF8A8A' }

const TEMPO_STEPS = [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.2]

// shortcut: offset and metronome per device in localStorage; move to backend storage with the Calibration/Setup screens.
const offsetMs = () => Number(localStorage.getItem('dh.offsetMs')) || 0
const metronomeOn = () => localStorage.getItem('dh.metronome') !== 'off'
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n)}`

export function playScreen(root: HTMLElement, chart: Chart) {
  const barMs = beatMs(chart.bpm) * 4
  const endMs = chartLength(chart) + 1500
  const totalBars = Math.ceil(chartLength(chart) / barMs) - LEAD_IN_BARS + 1

  root.innerHTML = `
    <div class="screen play">
      <header class="play-head">
        <button class="icon-btn" data-act="pause" aria-label="Pause">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg></button>
        <div class="play-title"><b></b><span id="bar"></span></div>
        <b class="play-score" id="score">0</b>
      </header>
      <div class="progress"><div id="progress"></div></div>
      <div class="hud">
        <span class="combo" id="combo"></span>
        <span id="acc"></span>
        <span class="judgment" id="judgment" aria-live="polite"></span>
      </div>
      <div class="highway"><canvas></canvas></div>
      <div class="tiles">${LANES.map(
        (p) => `<button class="tile" data-pad="${p}" style="color:${PAD_COLOR[p]}" aria-label="${PAD_NAME[p]}">${padIcon(p, 22)}<kbd>${KEY_OF[p]}</kbd></button>`,
      ).join('')}</div>
      <button class="kick-strip" data-pad="kick" aria-label="Kick">${padIcon('kick', 16)}Kick<kbd>Space</kbd></button>
      <p class="play-foot" id="foot"></p>
      <div class="sheet-wrap" hidden>
        <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
          <h2 id="sheet-title"></h2>
          <p id="sheet-text"></p>
          <div class="settings">
            <div class="setting">
              <span>Tempo</span>
              <div class="stepper">
                <button data-set="tempo-1" aria-label="Slower">−</button>
                <output id="tempo"></output>
                <button data-set="tempo+1" aria-label="Faster">+</button>
              </div>
            </div>
            <div class="setting">
              <span>Metronome</span>
              <button class="switch" data-set="metronome" id="metronome"></button>
            </div>
            <div class="setting">
              <span>Offset <small>hits feel late → +</small></span>
              <div class="stepper">
                <button data-set="offset-5" aria-label="Offset 5 ms less">−</button>
                <output id="offset"></output>
                <button data-set="offset+5" aria-label="Offset 5 ms more">+</button>
              </div>
            </div>
          </div>
          <button class="btn btn-primary" data-act="primary"></button>
          <button class="btn" data-act="restart">Restart</button>
          <a class="btn btn-quiet" href="#/songs">Quit to songs</a>
        </div>
      </div>
    </div>`

  const screen = root.querySelector<HTMLElement>('.play')!
  const $ = <T extends HTMLElement>(sel: string) => screen.querySelector<T>(sel)!
  $('.play-title b').textContent = chart.title
  const canvas = $<HTMLCanvasElement>('canvas')
  const g = canvas.getContext('2d')!
  const sheet = $('.sheet-wrap')

  const ctx = audio()
  let judge: Judge
  // Song clock: chart ms = anchorMs + (audible AudioContext time − anchorCtx) × rate. Re-anchored on tempo change.
  let anchorCtx = 0
  let anchorMs = 0
  let rate = 1
  let pausedAudible = 0 // audible context time when the song was paused
  let nextBeat = 0 // next metronome beat to schedule
  let state: 'ready' | 'playing' | 'paused' | 'done' = 'ready'
  let frozenMs = 0 // song time shown while not playing
  const flashUntil: Partial<Record<Pad, number>> = {}
  let judgmentUntil = 0

  const songMsAt = (perf: number) => anchorMs + (audibleTimeAt(perf) - anchorCtx) * 1000 * rate
  const bpmNow = () => Math.round(chart.bpm * rate)

  function start() {
    judge = new Judge(chart.notes, offsetMs())
    judge.rate = rate
    anchorMs = 0
    anchorCtx = ctx.currentTime + 0.15
    nextBeat = 0
    frozenMs = 0
    $('#judgment').textContent = ''
    setState('playing')
    updateHud()
  }

  function setState(s: typeof state) {
    state = s
    sheet.hidden = s === 'playing'
    if (s === 'playing') return void ctx.resume()
    if (s === 'paused') (pausedAudible = audibleTimeAt(performance.now())), void ctx.suspend()
    showSettings()
    const done = s === 'done'
    $('#sheet-title').textContent = { ready: chart.title, paused: 'Paused', done: 'Done' }[s]
    $('#sheet-text').textContent =
      s === 'ready'
        ? `${chart.bpm} BPM · one bar of clicks before the first note`
        : `${pct(judge.accuracy)} accuracy · ${judge.perfect} perfect · ${judge.good} good · ${judge.miss} miss${done ? ` · best combo ${judge.maxCombo}` : ''}`
    $('[data-act="primary"]').textContent = { ready: 'Start', paused: 'Resume', done: 'Play again' }[s]
    $('[data-act="restart"]').hidden = s !== 'paused'
    $<HTMLButtonElement>('[data-act="primary"]').focus()
  }

  const pct = (x: number) => `${(x * 100).toFixed(1)}%`

  function showBar(t: number) {
    const bar = Math.max(1, Math.min(totalBars, Math.floor(t / barMs) - LEAD_IN_BARS + 1))
    $('#bar').textContent = `Bar ${bar} / ${totalBars} · ${bpmNow()} BPM`
  }

  function showSettings() {
    $('#tempo').textContent = `${Math.round(rate * 100)}% · ${bpmNow()} BPM`
    $('#metronome').textContent = metronomeOn() ? 'On' : 'Off'
    $('#metronome').setAttribute('aria-pressed', String(metronomeOn()))
    $('#offset').textContent = `${signed(offsetMs())} ms`
    showFoot(isKitConnected())
    showBar(frozenMs)
  }

  function changeSetting(what: string) {
    if (what === 'metronome') localStorage.setItem('dh.metronome', metronomeOn() ? 'off' : 'on')
    else if (what.startsWith('offset')) {
      localStorage.setItem('dh.offsetMs', String(offsetMs() + Number(what.slice(6))))
      judge.offsetMs = offsetMs()
    } else if (what.startsWith('tempo')) {
      const i = TEMPO_STEPS.indexOf(rate) + Number(what.slice(5))
      if (i < 0 || i >= TEMPO_STEPS.length) return
      // Keep the song where it is: from the paused point, time runs at the new rate.
      anchorMs = frozenMs
      anchorCtx = pausedAudible
      rate = TEMPO_STEPS[i]
      judge.rate = rate
      const b = beatMs(chart.bpm)
      nextBeat = Math.ceil(frozenMs / b)
    }
    showSettings()
  }

  function updateHud() {
    $('#score').textContent = judge.score.toLocaleString('en-US')
    $('#combo').innerHTML = judge.combo ? `${judge.combo} <small>×${judge.multiplier}</small>` : ''
    $('#acc').textContent = judge.judged ? pct(judge.accuracy) : ''
  }

  function showJudgment(j: Judgment) {
    const el = $('#judgment')
    const ms = j.kind === 'miss' ? '' : ` <small>${j.offset > 0 ? '+' : j.offset < 0 ? '−' : '±'}${Math.abs(j.offset)} ms</small>`
    el.innerHTML = `${j.kind[0].toUpperCase()}${j.kind.slice(1)}${ms}`
    el.style.color = JUDGE_COLOR[j.kind]
    judgmentUntil = performance.now() + 600
  }

  /** `perf`: when the hit happened, in performance.now() time. */
  function hit(pad: Pad, perf: number) {
    flashUntil[pad] = performance.now() + 110
    if (state !== 'playing') return
    const j = judge.hit(pad, songMsAt(perf))
    if (j) showJudgment(j)
    updateHud()
  }

  function scheduleClicks(nowMs: number) {
    const b = beatMs(chart.bpm)
    for (; nextBeat * b < Math.min(nowMs + 150 * rate, endMs); nextBeat++)
      if (nextBeat * b >= nowMs - 20 && metronomeOn())
        click(anchorCtx + (nextBeat * b - anchorMs) / rate / 1000, nextBeat % 4 === 0)
  }

  function frame() {
    raf = requestAnimationFrame(frame)
    const now = performance.now()
    const t = state === 'playing' ? songMsAt(now) : frozenMs
    if (state === 'playing') {
      frozenMs = t
      scheduleClicks(t)
      const missed = judge.expire(t)
      if (missed.length) showJudgment(missed.at(-1)!), updateHud()
      if (t > endMs) setState('done')
      $('#progress').style.width = `${Math.min(100, (t / chartLength(chart)) * 100)}%`
      showBar(t)
    }
    if (now > judgmentUntil) $('#judgment').textContent = ''
    draw(t, now)
  }

  function draw(t: number, now: number) {
    const dpr = devicePixelRatio
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    const laneW = w / LANES.length
    const hitY = h - 24
    const yOf = (ms: number) => hitY - ((ms - t) / LOOKAHEAD_MS) * hitY

    LANES.forEach((_, i) => {
      g.fillStyle = i % 2 ? '#14161C' : '#121419'
      g.fillRect(i * laneW, 0, laneW, h)
    })
    const b = beatMs(chart.bpm)
    for (let k = Math.max(0, Math.floor(t / b)); k * b < t + LOOKAHEAD_MS; k++) {
      g.fillStyle = k % 4 === 0 ? '#2E323C' : '#1F222A'
      g.fillRect(0, Math.round(yOf(k * b)), w, 1)
    }

    const visible = chart.notes
      .map((n, i) => ({ n, r: judge?.results[i] }))
      .filter(({ n, r }) => n.time > t - 300 && n.time < t + LOOKAHEAD_MS && r?.kind !== 'perfect' && r?.kind !== 'good')
    for (const { n, r } of visible) {
      if (n.pad !== 'kick') continue
      g.globalAlpha = r ? 0.3 : 0.9
      g.fillStyle = PAD_COLOR.kick
      g.beginPath()
      g.roundRect(4, yOf(n.time) - 5, w - 8, 10, 5)
      g.fill()
    }
    const pillW = Math.min(laneW - 10, 56)
    for (const { n, r } of visible) {
      const lane = LANES.indexOf(n.pad)
      if (lane < 0) continue
      g.globalAlpha = r ? 0.3 : 1
      g.fillStyle = PAD_COLOR[n.pad]
      g.beginPath()
      g.roundRect(lane * laneW + (laneW - pillW) / 2, yOf(n.time) - 7, pillW, 14, 7)
      g.fill()
    }
    g.globalAlpha = 1

    const kickFlash = (flashUntil.kick ?? 0) > now
    g.fillStyle = kickFlash ? PAD_COLOR.kick : 'rgba(236,237,239,0.7)'
    g.fillRect(0, hitY - (kickFlash ? 2 : 1), w, kickFlash ? 4 : 2)
    LANES.forEach((p, i) => {
      const x = i * laneW + (laneW - pillW) / 2
      g.beginPath()
      g.roundRect(x, hitY - 5, pillW, 10, 5)
      if ((flashUntil[p] ?? 0) > now) {
        g.fillStyle = PAD_COLOR[p]
        g.fill()
      }
      g.strokeStyle = PAD_COLOR[p]
      g.lineWidth = 2
      g.stroke()
    })
  }

  // shortcut: hits are judged on the phone at WebSocket arrival time, which adds Wi-Fi jitter.
  // Upgrade: judge on the Mac against its song clock (CLAUDE.md) once the Mac loads charts and syncs clocks.
  const offHit = onKitHit((pad, arrivedAt) => hit(pad, arrivedAt))

  const showFoot = (mac: boolean) => {
    $('#foot').textContent = `${mac ? 'Mac connected: play the kit' : 'No Mac: tap the pads or use the keys'} · offset ${signed(offsetMs())} ms`
    screen.classList.toggle('show-keys', !mac)
  }
  showFoot(isKitConnected())
  const offStatus = onKitStatus(showFoot)

  screen.addEventListener('pointerdown', (e) => {
    const pad = (e.target as HTMLElement).closest<HTMLElement>('[data-pad]')?.dataset.pad as Pad | undefined
    if (pad) e.preventDefault(), hit(pad, e.timeStamp)
  })
  screen.addEventListener('click', (e) => {
    const set = (e.target as HTMLElement).closest<HTMLElement>('[data-set]')?.dataset.set
    if (set) return changeSetting(set)
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act
    if (act === 'pause' && state === 'playing') setState('paused')
    else if (act === 'restart') void unlockAudio().then(start)
    else if (act === 'primary') void unlockAudio().then(() => (state === 'paused' ? setState('playing') : start()))
  })
  const onKey = (e: KeyboardEvent) => {
    if (e.repeat || e.metaKey || e.ctrlKey) return
    if (e.key === 'Escape' && state === 'playing') return setState('paused')
    const pad = KEYS[e.key.toLowerCase()]
    if (!pad || state !== 'playing') return // keys work normally in the menus
    e.preventDefault() // else Space would also press whichever button has focus
    hit(pad, e.timeStamp)
  }
  const onHide = () => document.hidden && state === 'playing' && setState('paused')
  addEventListener('keydown', onKey)
  document.addEventListener('visibilitychange', onHide)

  judge = new Judge(chart.notes, offsetMs())
  updateHud()
  let raf = requestAnimationFrame(frame)
  // Started from the Songs tap, audio is already unlocked: begin at once. Otherwise ask for a tap first.
  if (ctx.state === 'running') start()
  else setState('ready')

  return () => {
    cancelAnimationFrame(raf)
    offHit()
    offStatus()
    removeEventListener('keydown', onKey)
    document.removeEventListener('visibilitychange', onHide)
    if (state === 'paused') void ctx.resume()
  }
}
