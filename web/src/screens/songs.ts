// Songs library: one list, genre filter, tap a song to see its pads and play it.

import { unlockAudio } from '../audio'
import { DEMO_SONGS, PAD_COLOR, PAD_NAME, chartLength, type Chart, type Pad } from '../chart'
import { padIcon } from '../icons'
import { isKitConnected, onKitStatus } from '../kit'
import { tabBar } from '../nav'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, '0')}`
const padsOf = (c: Chart) => [...new Set(c.notes.map((n) => n.pad))] as Pad[]

// shortcut: demo songs only; load the library from /api when the backend stores songs.
const songs = DEMO_SONGS

export function songsScreen(root: HTMLElement) {
  let genre = 'All'
  let query = ''
  let open: string | undefined

  root.innerHTML = `
    <div class="screen songs">
      <header class="songs-head">
        <h1>Songs</h1>
        <span class="chip" role="status" id="kit"></span>
      </header>
      <label class="search">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
        <input type="search" placeholder="Search" aria-label="Search songs">
      </label>
      <div class="genres" role="group" aria-label="Genre"></div>
      <ul class="song-list"></ul>
      ${tabBar('songs')}
    </div>`

  const kit = root.querySelector<HTMLElement>('#kit')!
  const genresEl = root.querySelector<HTMLElement>('.genres')!
  const list = root.querySelector<HTMLElement>('.song-list')!

  const showKit = (on: boolean) => {
    kit.className = `chip ${on ? 'chip-ok' : 'chip-warn'}`
    kit.innerHTML = `<span class="dot"></span>${on ? 'Mac connected' : 'No Mac · tap mode'}`
  }

  function render() {
    const genres = ['All', ...new Set(songs.map((s) => s.genre))]
    genresEl.innerHTML = genres
      .map((g) => `<button class="pill" data-genre="${esc(g)}" aria-pressed="${g === genre}">${esc(g)}</button>`)
      .join('')
    const shown = songs.filter(
      (s) => (genre === 'All' || s.genre === genre) && s.title.toLowerCase().includes(query.toLowerCase()),
    )
    list.innerHTML = shown.length
      ? shown.map((s) => songRow(s, s.id === open)).join('')
      : `<li class="empty">No songs match.</li>`
  }

  function songRow(s: Chart, isOpen: boolean) {
    const details = isOpen
      ? `<div class="song-details">
          <div class="song-pads">${padsOf(s)
            .map((p) => `<span class="pad-chip" style="color:${PAD_COLOR[p]}" title="${PAD_NAME[p]}">${padIcon(p, 22)}</span>`)
            .join('')}</div>
          <a class="btn btn-primary" href="#/play/${encodeURIComponent(s.id)}" data-play>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>Play</a>
        </div>`
      : ''
    return `<li class="song${isOpen ? ' open' : ''}">
      <button class="song-row" data-song="${esc(s.id)}" aria-expanded="${isOpen}">
        <span class="song-title">${esc(s.title)}</span>
        <span class="song-meta">${esc(s.genre)} · ${s.bpm} BPM · ${mmss(chartLength(s))}</span>
      </button>${details}</li>`
  }

  // Listen on the screen, not root: root outlives this screen.
  root.querySelector('.songs')!.addEventListener('click', (e) => {
    const el = e.target as HTMLElement
    const g = el.closest<HTMLElement>('[data-genre]')
    const row = el.closest<HTMLElement>('[data-song]')
    if (el.closest('[data-play]')) unlockAudio() // inside the tap, or iOS keeps audio (and the song clock) off
    else if (g) (genre = g.dataset.genre!), render()
    else if (row) (open = open === row.dataset.song ? undefined : row.dataset.song), render()
  })
  root.querySelector('input')!.addEventListener('input', (e) => {
    query = (e.target as HTMLInputElement).value
    render()
  })

  showKit(isKitConnected())
  const off = onKitStatus(showKit)
  render()
  return () => void off()
}
