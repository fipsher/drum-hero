// Grooves library: short loops to drill, each with a tempo goal. Tap one to practise it.

import { unlockAudio } from '../audio'
import { GROOVES, totalBars, type Chart } from '../chart'
import { stepTempo } from '../clock'
import { tabBar } from '../nav'
import { bestRate, lastPractised } from '../stage'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const bpmAt = (c: Chart, rate: number) => Math.round(c.bpm * rate)
const href = (c: Chart) => `#/practice/${encodeURIComponent(c.id)}/1`
const PLAY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>'

export function groovesScreen(root: HTMLElement) {
  let kind = 'All'
  const last = GROOVES.find((g) => g.id === lastPractised())

  function continueCard() {
    if (!last) return ''
    const best = bestRate(last.id)
    const next = best ? stepTempo(best, 1) : undefined
    const text = !best
      ? 'Not clean yet. Keep going.'
      : `Clean at ${bpmAt(last, best)} BPM.${next ? ` Next step: ${bpmAt(last, next)}` : ''}`
    return `<a class="continue" href="${href(last)}" data-audio>
      <span><small>Continue</small><b>${esc(last.title)}</b><span>${text}</span></span>
      <span class="continue-play">${PLAY}</span></a>`
  }

  root.innerHTML = `
    <div class="screen library grooves">
      <header class="lib-head">
        <h1>Grooves</h1>
        <p>Short loops to drill. Each one has a tempo goal.</p>
      </header>
      ${continueCard()}
      <div class="genres" role="group" aria-label="Kind"></div>
      <ul class="groove-list"></ul>
      ${tabBar('grooves')}
    </div>`
  const screen = root.querySelector<HTMLElement>('.grooves')!
  const kindsEl = screen.querySelector<HTMLElement>('.genres')!
  const list = screen.querySelector<HTMLElement>('.groove-list')!

  function render() {
    kindsEl.innerHTML = ['All', ...new Set(GROOVES.map((g) => g.genre))]
      .map((k) => `<button class="pill" data-kind="${esc(k)}" aria-pressed="${k === kind}">${esc(k)}</button>`)
      .join('')
    list.innerHTML = GROOVES.filter((g) => kind === 'All' || g.genre === kind)
      .map((g) => {
        const best = bestRate(g.id)
        const bars = totalBars(g)
        return `<li><a class="groove" href="${href(g)}" data-audio>
          <span class="groove-top"><b>${esc(g.title)}</b><span>${esc(g.genre)} · ${bars} bar${bars > 1 ? 's' : ''}</span></span>
          <span class="groove-progress">
            <span class="meter"><span style="width:${Math.min(100, best * 100)}%" class="${best >= 1 ? 'done' : ''}"></span></span>
            <span>${best ? bpmAt(g, best) : '—'} / ${g.bpm} BPM</span>
          </span></a></li>`
      })
      .join('')
  }

  screen.addEventListener('click', (e) => {
    const el = e.target as HTMLElement
    const k = el.closest<HTMLElement>('[data-kind]')?.dataset.kind
    if (k) (kind = k), render()
    else if (el.closest('[data-audio]')) void unlockAudio() // inside the tap, or iOS keeps audio off on the next screen
  })
  render()
  return () => {}
}
