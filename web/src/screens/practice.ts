// Practice: loop a few bars of a song, slower, with wait mode and auto speed-up.

import { loadTrack, unlockAudio } from '../audio'
import { VideoMusic } from '../youtube'
import { barMsOf, barStart, isGroove, totalBars, type Chart, type Pad } from '../chart'
import { SongClock, TEMPO_STEPS, stepTempo } from '../clock'
import { padIcon } from '../icons'
import { GOOD_MS, Judge } from '../judge'
import {
  Stage, bestRate, bindPads, lateGraceMs, metronomeOn, musicStartMs, offsetMs, setBestRate, setLastPractised, showJudgment, stageHtml, toggleMetronome, viewButtonHtml, visualMs,
} from '../stage'

const LENGTHS = [2, 4, 8]
const CLEAN = 0.9 // a loop this accurate counts toward auto speed-up
const CLEAN_LOOPS = 2

const PAUSE_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
const PLAY_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>'

export function practiceScreen(root: HTMLElement, chart: Chart, fromBar: number) {
  const bars = totalBars(chart)
  let len = Math.min(4, bars)
  let from = Math.max(1, Math.min(fromBar, bars - len + 1))
  const aids = { wait: false, auto: false }

  root.innerHTML = `
    <div class="screen play practice">
      <header class="play-head">
        <a class="icon-btn" href="${isGroove(chart) ? '#/grooves' : `#/play/${encodeURIComponent(chart.id)}`}" aria-label="Back">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></a>
        <div class="play-title"><b></b><span id="sub"></span></div>
        ${viewButtonHtml()}
        <button class="icon-btn" data-act="toggle" id="toggle"></button>
      </header>
      <div class="map-row">
        <div class="song-map" role="group" aria-label="Tap a bar to loop from there">${Array.from(
          { length: bars },
          (_, i) => `<button data-bar="${i + 1}" aria-label="Loop from bar ${i + 1}"></button>`,
        ).join('')}</div>
        <button class="len-btn" data-act="len" id="len"${bars > 2 ? '' : ' hidden'}></button>
      </div>
      <div class="hud">
        <span id="history"></span>
        <span class="judgment" id="judgment" aria-live="polite"></span>
      </div>
      ${stageHtml()}
      <div class="toolbar">
        <div class="stepper">
          <button data-act="tempo-1" aria-label="Slower">−</button>
          <output id="tempo"></output>
          <button data-act="tempo+1" aria-label="Faster">+</button>
        </div>
        <button class="aid" data-aid="wait" aria-label="Wait mode: the song stops until you hit the right pad">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/></svg>Wait</button>
        <button class="aid" data-aid="click" aria-label="Metronome">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M7 21h10L14.5 4h-5z"/><path d="M12 15l5-8"/></svg>Click</button>
        <button class="aid" data-aid="auto" aria-label="Auto speed-up after ${CLEAN_LOOPS} clean loops">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 13l6-6 6 6M6 19l6-6 6 6"/></svg>Auto</button>
      </div>
    </div>`

  const screen = root.querySelector<HTMLElement>('.practice')!
  const $ = <T extends HTMLElement>(sel: string) => screen.querySelector<T>(sel)!
  $('.play-title b').textContent = chart.title
  const highway = new Stage(screen, chart)
  const badge = $('.badge')
  const clock = new SongClock(chart.bpm)
  // Starts at the best clean tempo so far, else a bit slower than the song.
  clock.rate = TEMPO_STEPS.includes(bestRate(chart.id)) ? bestRate(chart.id) : 0.8
  let judge = new Judge([], offsetMs())
  let loop = 0
  let paused = true
  let waitFor: number[] = [] // note indices the song is waiting for (wait mode)
  let cleanStreak = 0
  const history: number[] = []
  let judgmentUntil = 0
  let gone = false
  // The song's audio is fetched and decoded before the first loop. unlockAudio() first: it must run inside the tap.
  const yt = chart.audio ? undefined : chart.youtube // the audio file wins when a song has both
  const video = yt ? new VideoMusic(screen.querySelector<HTMLElement>('.highway')!.appendChild(document.createElement('div')), yt.id) : undefined
  const loaded = Promise.all([chart.audio ? loadTrack(chart.audio) : undefined, video?.ready]).then(([b]) => clock.setTrack(b, musicStartMs(chart)))
  const ready = () => Promise.all([unlockAudio(), loaded])

  const loopStart = () => barStart(chart, from)
  const loopEnd = () => barStart(chart, from + len)

  function startLoop() {
    judge = new Judge(chart.notes.filter((n) => n.time >= loopStart() && n.time < loopEnd()), offsetMs())
    judge.rate = clock.rate
    waitFor = []
    loop++
    paused = false
    setLastPractised(chart.id)
    clock.startFrom(loopStart() - barMsOf(chart)) // one bar of count-in every loop
    show()
  }

  function endLoop() {
    if (judge.judged) history.push(judge.accuracy)
    const clean = judge.accuracy >= CLEAN && !aids.wait
    if (clean && clock.rate > bestRate(chart.id)) setBestRate(chart.id, clock.rate)
    cleanStreak = clean ? cleanStreak + 1 : 0
    const faster = stepTempo(clock.rate, 1)
    if (aids.auto && cleanStreak >= CLEAN_LOOPS && faster !== undefined && clock.rate < 1) {
      clock.rate = faster
      cleanStreak = 0
      toast(`Tempo up: ${Math.round(faster * 100)}%`)
    }
    startLoop()
  }

  function setPaused(p: boolean) {
    if (loop === 0) return video?.unlock(), void ready().then(() => !gone && loop === 0 && startLoop()) // first ▶: needs the tap to start audio on iOS
    paused = p
    if (p) clock.pause()
    else if (!waitFor.length) clock.resume()
    show()
  }

  function toast(text: string) {
    $('#judgment').textContent = text
    $('#judgment').style.color = '#F2C77A'
    judgmentUntil = performance.now() + 1500
  }

  function show() {
    const bpm = Math.round(chart.bpm * clock.rate)
    $('#sub').textContent = `Bars ${from}–${from + len - 1}${loop ? ` · loop ${loop}` : ''}`
    $('#len').textContent = `${len} bars`
    $('#tempo').innerHTML = `${bpm} <small>${Math.round(clock.rate * 100)}%</small>`
    $('#toggle').innerHTML = paused ? PLAY_ICON : PAUSE_ICON
    $('#toggle').setAttribute('aria-label', paused ? 'Play' : 'Pause')
    screen.querySelectorAll<HTMLElement>('[data-bar]').forEach((b) => {
      const bar = Number(b.dataset.bar)
      b.classList.toggle('in-loop', bar >= from && bar < from + len)
    })
    const on = { ...aids, click: metronomeOn() }
    screen.querySelectorAll<HTMLElement>('[data-aid]').forEach((b) => b.setAttribute('aria-pressed', String(on[b.dataset.aid as keyof typeof on])))
    $('#history').textContent = history.length ? `Loops: ${history.slice(-4).map((a) => Math.round(a * 100)).join(' · ')}%` : ''

    badge.hidden = !(paused || waitFor.length)
    if (paused) badge.textContent = loop ? 'Paused' : 'Tap ▶ to start'
    else if (waitFor.length)
      badge.innerHTML = `Waiting for ${[...new Set(waitFor.map((i) => judge.notes[i].pad))]
        .map((p) => `<span class="badge-pad" data-badge-pad="${p}">${padIcon(p, 18)}</span>`)
        .join('')}`
  }

  function hit(pad: Pad, perf: number) {
    highway.flash(pad)
    if (paused || loop === 0) return
    if (waitFor.length) {
      const i = waitFor.find((i) => judge.notes[i].pad === pad)
      if (i === undefined) return
      // Waiting: the right pad counts, whatever the timing.
      judge.hit(pad, judge.notes[i].time + judge.offsetMs * judge.rate)
      waitFor = waitFor.filter((x) => x !== i)
      if (!waitFor.length) clock.resume()
      return show()
    }
    const j = judge.hit(pad, clock.at(perf))
    if (j) showJudgment($('#judgment'), j), (judgmentUntil = performance.now() + 600)
  }

  function frame() {
    raf = requestAnimationFrame(frame)
    const t = clock.at()
    video?.follow(clock.running ? (t - musicStartMs(chart)) / 1000 : null, clock.rate)
    if (clock.running) {
      clock.tickMetronome(t, loopEnd(), metronomeOn())
      if (aids.wait) {
        const next = judge.notes.findIndex((n, i) => !judge.results[i] && n.time <= t)
        if (next >= 0) {
          const at = judge.notes[next].time
          waitFor = judge.notes.flatMap((n, i) => (!judge.results[i] && Math.abs(n.time - at) < 5 ? [i] : []))
          clock.pause()
          show()
        }
      } else {
        const missed = judge.expire(t - lateGraceMs() * clock.rate)
        if (missed.length) showJudgment($('#judgment'), missed.at(-1)!), (judgmentUntil = performance.now() + 600)
      }
      if (t > loopEnd() + (GOOD_MS + lateGraceMs()) * clock.rate) endLoop() // the last hit may still be on its way
    }
    if (performance.now() > judgmentUntil) $('#judgment').textContent = ''
    highway.draw(t + visualMs() * clock.rate, judge.notes, judge.results, loopEnd())
  }

  const unbind = bindPads(screen, {
    onHit: hit,
    active: () => !paused,
    onEscape: () => setPaused(!paused),
  })
  screen.addEventListener('click', (e) => {
    const el = e.target as HTMLElement
    const bar = el.closest<HTMLElement>('[data-bar]')?.dataset.bar
    const aid = el.closest<HTMLElement>('[data-aid]')?.dataset.aid
    const act = el.closest<HTMLElement>('[data-act]')?.dataset.act
    if (bar) {
      from = Math.max(1, Math.min(Number(bar), bars - len + 1))
      if (loop) startLoop()
      else show()
    } else if (aid === 'click') toggleMetronome(), show()
    else if (aid === 'wait' || aid === 'auto') {
      aids[aid] = !aids[aid]
      if (aid === 'wait' && !aids.wait && waitFor.length) {
        waitFor = []
        if (!paused) clock.resume()
      }
      show()
    } else if (act === 'toggle') setPaused(!paused)
    else if (act === 'view') highway.cycle()
    else if (act === 'len') {
      len = LENGTHS[(LENGTHS.indexOf(len) + 1) % LENGTHS.length]
      len = Math.min(len, bars)
      from = Math.max(1, Math.min(from, bars - len + 1))
      if (loop) startLoop()
      else show()
    } else if (act?.startsWith('tempo')) {
      const rate = stepTempo(clock.rate, Number(act.slice(5)))
      if (rate === undefined) return
      clock.setRate(rate)
      judge.rate = rate
      cleanStreak = 0
      show()
    }
  })
  const onHide = () => document.hidden && !paused && setPaused(true)
  document.addEventListener('visibilitychange', onHide)

  let raf = requestAnimationFrame(frame)
  show()
  if (chart.audio) toast('Loading the music…')
  // Runs at once when the tap that got here unlocked audio. A video waits for ▶: iOS only starts its sound from a tap.
  if (video) toast('Tap ▶ to start with the video')
  else void ready().then(() => !gone && loop === 0 && startLoop())

  return () => {
    gone = true
    clock.stopTrack()
    video?.destroy()
    cancelAnimationFrame(raf)
    unbind()
    document.removeEventListener('visibilitychange', onHide)
    if (!clock.running) void unlockAudio()
  }
}
