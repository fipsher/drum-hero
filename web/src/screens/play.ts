// Play: a whole song. Highway on a canvas, HUD and menus in DOM. Ends on the Results screen.

import { hasBackend } from '../api'
import { audio, loadTrack, unlockAudio } from '../audio'
import { canEdit, isBuiltIn } from '../editable'
import { flagBar } from '../flags'
import { barAt, chartLength, playStartMs, totalBars, type Chart, type Pad } from '../chart'
import { SongClock, stepTempo } from '../clock'
import { Judge } from '../judge'
import { VideoMusic } from '../youtube'
import { setLastRun } from '../run'
import { SECTION_BARS } from '../summary'
import {
  Stage, bindPads, lateGraceMs, latencyText, metronomeOn, musicOffsetMs, musicStartMs, visualMs, offsetMs, pct, setMusicOffsetMs, setOffsetMs,
  VIEWS, VIEW_NAME, setViewMode, showJudgment, signed, stageHtml, toggleMetronome, viewButtonHtml, viewMode, type View,
} from '../stage'

export function playScreen(root: HTMLElement, chart: Chart) {
  const endMs = chartLength(chart) + 1500
  const bars = totalBars(chart)

  root.innerHTML = `
    <div class="screen play">
      <header class="play-head">
        <button class="icon-btn" data-act="pause" aria-label="Pause">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg></button>
        <div class="play-title"><b></b><span id="bar"></span></div>
        ${viewButtonHtml()}
        <b class="play-score" id="score">0</b>
      </header>
      <div class="progress"><div id="progress"></div></div>
      <div class="hud">
        <span class="combo" id="combo"></span>
        <span id="acc"></span>
        <span class="judgment" id="judgment" aria-live="polite"></span>
      </div>
      ${stageHtml()}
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
              <span>View</span>
              <div class="segmented" role="group" aria-label="View">${VIEWS.map((v) => `<button data-set="view:${v}">${VIEW_NAME[v]}</button>`).join('')}</div>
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
            <div class="setting" id="music-row" hidden>
              <span>Music <small>music late → −</small></span>
              <div class="stepper">
                <button data-set="music-1000" aria-label="Music 1 second earlier">«</button>
                <button data-set="music-10" aria-label="Music 10 ms earlier">−</button>
                <output id="music"></output>
                <button data-set="music+10" aria-label="Music 10 ms later">+</button>
                <button data-set="music+1000" aria-label="Music 1 second later">»</button>
              </div>
            </div>
            <div class="setting" id="video-sync" hidden>
              <span>Line up the video <small>Play the video above to the first drum hit, pause it, then tap</small></span>
              <button class="btn" data-act="sync-video">Drums start here</button>
            </div>
          </div>
          <button class="btn btn-primary" data-act="primary"></button>
          <a class="btn btn-practice" id="practice" href="#">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/></svg>
            <span><b>Practice this part</b><small id="practice-text"></small></span></a>
          <div class="btn-row">
            <button class="btn" data-act="restart">Restart</button>
            <button class="btn" data-act="end">End song</button>
          </div>
          <div class="btn-row" id="fix-row">
            <button class="btn" data-act="flag">Flag this bar</button>
            <a class="btn" id="edit-here" href="#">Edit here</a>
          </div>
          <a class="btn btn-quiet" href="#/songs">Quit to songs</a>
        </div>
      </div>
    </div>`

  const screen = root.querySelector<HTMLElement>('.play')!
  const $ = <T extends HTMLElement>(sel: string) => screen.querySelector<T>(sel)!
  $('.play-title b').textContent = chart.title
  const highway = new Stage(screen, chart)
  const sheet = $('.sheet-wrap')
  const clock = new SongClock(chart.bpm)
  let judge = new Judge(chart.notes, offsetMs())
  let state: 'ready' | 'playing' | 'paused' = 'ready'
  let judgmentUntil = 0
  let mac = false
  // Music: the song's audio file, else its YouTube video. Either is loaded before play starts.
  const yt = chart.audio ? undefined : chart.youtube
  const video = yt ? new VideoMusic(screen.querySelector<HTMLElement>('.highway')!.appendChild(document.createElement('div')), yt.id) : undefined
  let loading = !!chart.audio || !!video
  let track: AudioBuffer | undefined
  let videoOk = false
  let gone = false

  const bpmNow = () => Math.round(chart.bpm * clock.rate)
  const barNow = (t: number) => Math.max(1, Math.min(bars, barAt(chart, t)))

  function start() {
    if (loading) return
    judge = new Judge(chart.notes, offsetMs())
    judge.rate = clock.rate
    clock.startFrom(playStartMs(chart))
    $('#judgment').textContent = ''
    setState('playing')
    updateHud()
  }

  function finish() {
    clock.stopTrack()
    clock.pause()
    void audio().resume() // Results has no clock; leave audio usable for the next song
    setLastRun({ chart, judge, rate: clock.rate })
    location.hash = '#/results'
  }

  function setState(s: typeof state) {
    state = s
    sheet.hidden = s === 'playing'
    if (s === 'playing') return clock.resume()
    if (s === 'paused') clock.pause()
    const bar = barNow(clock.at())
    const from = Math.max(1, Math.min(bar, bars - SECTION_BARS + 1))
    $('#sheet-title').textContent = s === 'ready' ? chart.title : 'Paused'
    const music = !chart.audio && !video ? '' : loading ? ' · loading the music…'
      : track || videoOk ? ' · with music' : ' · music not available, playing without it'
    $('#sheet-text').textContent =
      s === 'ready'
        ? `${chart.bpm} BPM · one bar of clicks before the first note${music}`
        : `Bar ${bar} of ${bars} · ${pct(judge.accuracy)} so far`
    $('[data-act="primary"]').textContent = s === 'ready' ? 'Start' : 'Resume'
    $<HTMLButtonElement>('[data-act="primary"]').disabled = loading
    for (const sel of ['#practice', '.btn-row']) $(sel).hidden = s !== 'paused'
    $('[data-act="flag"]').hidden = !hasBackend() || isBuiltIn(chart.id)
    $('[data-act="flag"]').textContent = 'Flag this bar'
    $('#edit-here').hidden = !canEdit(chart)
    $<HTMLAnchorElement>('#edit-here').href = `#/edit/${encodeURIComponent(chart.id)}/${bar}`
    $('#fix-row').hidden = s !== 'paused' || ($('[data-act="flag"]').hidden && $('#edit-here').hidden)
    $<HTMLAnchorElement>('#practice').href = `#/practice/${encodeURIComponent(chart.id)}/${from}`
    $('#practice-text').textContent = `Loop bars ${from}–${from + SECTION_BARS - 1}, slow down, wait for hits`
    showSettings()
    // YouTube's player must not be covered: start the sheet below it (it scrolls if that leaves too little room).
    const player = video && screen.querySelector('.highway iframe')
    sheet.style.paddingTop = player ? `${player.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top + 8}px` : ''
    $<HTMLButtonElement>('[data-act="primary"]').focus()
  }

  function showBar(t: number) {
    $('#bar').textContent = `Bar ${barNow(t)} / ${bars} · ${bpmNow()} BPM`
  }

  function showSettings() {
    $('#tempo').textContent = `${Math.round(clock.rate * 100)}% · ${bpmNow()} BPM`
    screen.querySelectorAll<HTMLElement>('[data-set^="view:"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.set === `view:${viewMode()}`)))
    $('#metronome').textContent = metronomeOn() ? 'On' : 'Off'
    $('#metronome').setAttribute('aria-pressed', String(metronomeOn()))
    $('#offset').textContent = `${signed(offsetMs())} ms`
    $('#music-row').hidden = !track && !videoOk
    $('#video-sync').hidden = !videoOk
    $('#music').textContent = `${signed(musicOffsetMs(chart.id))} ms`
    const net = mac && latencyText() ? ` · ${latencyText()}` : ''
    $('#foot').textContent = `${mac ? 'Mac connected: play the kit' : 'No Mac: tap the pads or use the keys'}${net} · offset ${signed(offsetMs())} ms`
    showBar(clock.at())
  }

  function changeSetting(what: string) {
    if (what === 'metronome') toggleMetronome()
    else if (what.startsWith('view:')) setViewMode(what.slice(5) as View), highway.applyView()
    else if (what.startsWith('offset')) setOffsetMs((judge.offsetMs = offsetMs() + Number(what.slice(6))))
    else if (what.startsWith('music')) {
      setMusicOffsetMs(chart.id, musicOffsetMs(chart.id) + Number(what.slice(5)))
      clock.setTrack(track, musicStartMs(chart))
    }
    else if (what.startsWith('tempo')) {
      const rate = stepTempo(clock.rate, Number(what.slice(5)))
      if (rate === undefined) return
      clock.setRate(rate)
      judge.rate = rate
    }
    showSettings()
    if (video && !video.rateOk) $('#sheet-text').textContent = `YouTube can't play at ${Math.round(clock.rate * 100)}%: the video waits until you go back to a speed it has.`
  }

  function updateHud() {
    $('#score').textContent = judge.score.toLocaleString('en-US')
    $('#combo').innerHTML = judge.combo ? `${judge.combo} <small>×${judge.multiplier}</small>` : ''
    $('#acc').textContent = judge.judged ? pct(judge.accuracy) : ''
  }

  function hit(pad: Pad, perf: number) {
    highway.flash(pad)
    if (state !== 'playing') return
    const j = judge.hit(pad, clock.at(perf))
    if (j) showJudgment($('#judgment'), j), (judgmentUntil = performance.now() + 600)
    updateHud()
  }

  function frame() {
    raf = requestAnimationFrame(frame)
    const t = clock.at()
    video?.follow(state === 'playing' ? (t - musicStartMs(chart)) / 1000 : null, clock.rate)
    if (state === 'playing') {
      clock.tickMetronome(t, endMs, metronomeOn())
      const missed = judge.expire(t - lateGraceMs() * clock.rate)
      if (missed.length) showJudgment($('#judgment'), missed.at(-1)!), (judgmentUntil = performance.now() + 600), updateHud()
      if (t > endMs) return finish()
      $('#progress').style.width = `${Math.min(100, (t / chartLength(chart)) * 100)}%`
      showBar(t)
    }
    if (performance.now() > judgmentUntil) $('#judgment').textContent = ''
    highway.draw(t + visualMs() * clock.rate, judge.notes, judge.results)
  }

  const unbind = bindPads(screen, {
    onHit: hit,
    active: () => state === 'playing',
    onEscape: () => state === 'playing' && setState('paused'),
    onMac: (connected) => ((mac = connected), showSettings()),
  })
  screen.addEventListener('click', (e) => {
    const el = e.target as HTMLElement
    const set = el.closest<HTMLElement>('[data-set]')?.dataset.set
    if (set) return changeSetting(set)
    const act = el.closest<HTMLElement>('[data-act]')?.dataset.act
    if (act === 'view') highway.cycle(), showSettings()
    else if (act === 'pause' && state === 'playing') setState('paused')
    else if (act === 'restart') video?.unlock(), void unlockAudio().then(start)
    else if (act === 'flag') {
      const b = barNow(clock.at())
      flagBar(chart.id, b)
      $('[data-act="flag"]').textContent = `Bar ${b} flagged`
    } else if (act === 'end') finish()
    else if (act === 'sync-video' && video) {
      // The video's current moment = the chart's first note: solve the offset for it.
      setMusicOffsetMs(chart.id, Math.round(chart.notes[0].time - video.time() * 1000 - (chart.youtube?.startMs ?? 0)))
      showSettings()
      $('#sheet-text').textContent = `Drums start at ${video.time().toFixed(1)} s in the video. Start, then fine-tune with − and + if needed.`
    }
    else if (act === 'primary') video?.unlock(), void unlockAudio().then(() => (state === 'paused' ? setState('playing') : start()))
    else if (el.closest('#practice')) void audio().resume()
  })
  const onHide = () => document.hidden && state === 'playing' && setState('paused')
  document.addEventListener('visibilitychange', onHide)

  updateHud()
  let raf = requestAnimationFrame(frame)
  setState('ready')
  void Promise.all([chart.audio ? loadTrack(chart.audio) : undefined, video?.ready]).then(([buffer, ok]) => {
    if (gone) return
    track = buffer
    videoOk = !!ok
    loading = false
    clock.setTrack(track, musicStartMs(chart))
    // Started from the Songs tap, audio is already unlocked: begin at once. Otherwise ask for a tap first.
    // A video always waits for the Start tap: iOS only starts its sound from one.
    if (audio().state === 'running' && !videoOk) start()
    else setState('ready')
  })

  return () => {
    gone = true
    clock.stopTrack()
    video?.destroy()
    cancelAnimationFrame(raf)
    unbind()
    document.removeEventListener('visibilitychange', onHide)
    if (!clock.running) void audio().resume()
  }
}
