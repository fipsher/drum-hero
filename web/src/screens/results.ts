// Results of the last run: accuracy, timing spread, per-pad table, and the way into practice.

import { unlockAudio } from '../audio'
import { PAD_COLOR, PAD_NAME } from '../chart'
import { padIcon } from '../icons'
import { lastRun } from '../run'
import { pct, signed } from '../stage'
import { summarize } from '../summary'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export function resultsScreen(root: HTMLElement) {
  const run = lastRun()
  if (!run) {
    location.replace('#/songs') // reloaded: the run lived in memory only
    return () => {}
  }
  const { chart, rate } = run
  const s = summarize(chart, run.judge)
  const id = encodeURIComponent(chart.id)
  const maxBin = Math.max(1, ...s.bins)
  const timing = s.avgOffset === undefined ? '' : s.avgOffset === 0 ? 'on the beat' : `${Math.abs(s.avgOffset)} ms ${s.avgOffset < 0 ? 'early' : 'late'}`

  root.innerHTML = `
    <div class="screen results">
      <header>
        <p class="results-song">${esc(chart.title)} · ${Math.round(chart.bpm * rate)} BPM${rate === 1 ? '' : ` (${Math.round(rate * 100)}%)`}</p>
        <h1 class="results-acc">${pct(s.accuracy)}</h1>
      </header>
      <div class="stat-row">
        <div><span>Score</span><b>${s.score.toLocaleString('en-US')}</b></div>
        <div><span>Combo</span><b>${s.maxCombo}</b></div>
        <div><span class="perfect">Perfect</span><b>${s.perfect}</b></div>
        <div><span class="miss">Miss</span><b>${s.miss}</b></div>
      </div>
      <section class="card">
        <div class="card-head"><span class="label">Timing</span><span>${timing ? `avg <b>${timing}</b>` : 'no hits'}</span></div>
        <div class="histogram" role="img" aria-label="Hits by timing from 60 ms early to 60 ms late">${s.bins
          .map((n, i) => `<div style="height:${Math.max(2, (n / maxBin) * 100)}%" class="${i >= 3 && i <= 8 ? 'in' : ''}"></div>`)
          .join('')}</div>
        <div class="axis"><span>early</span><span>on the beat</span><span>late</span></div>
      </section>
      <section class="card table-card">
        <table class="pads">
          <thead><tr><th scope="col">Pad</th><th scope="col">Hit</th><th scope="col">Timing</th><th scope="col">Miss</th></tr></thead>
          <tbody>${s.pads
            .map(
              (p) => `<tr><th scope="row"><span style="color:${PAD_COLOR[p.pad]}">${padIcon(p.pad, 20)}</span>${PAD_NAME[p.pad]}</th>
                <td>${Math.round((p.hits / p.notes) * 100)}%</td>
                <td>${p.avgOffset === undefined ? '—' : `${signed(p.avgOffset)} ms`}</td>
                <td>${p.misses}</td></tr>`,
            )
            .join('')}</tbody>
        </table>
      </section>
      ${s.weakest ? `<p class="results-note">Most misses: bars ${s.weakest.from}–${s.weakest.to} (${s.weakest.misses}).</p>` : ''}
      <div class="results-actions">
        <a class="btn btn-primary" href="#/play/${id}" data-audio>Play again</a>
        ${s.weakest ? `<a class="btn btn-practice-plain" href="#/practice/${id}/${s.weakest.from}" data-audio>Practice bars ${s.weakest.from}–${s.weakest.to}</a>` : ''}
        <a class="btn btn-quiet" href="#/songs">Back to songs</a>
      </div>
    </div>`

  const screen = root.querySelector<HTMLElement>('.results')!
  // Inside the tap, or iOS keeps audio (and the song clock) off on the next screen.
  screen.addEventListener('click', (e) => (e.target as HTMLElement).closest('[data-audio]') && void unlockAudio())
  return () => {}
}
