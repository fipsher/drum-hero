// Songs library: one list, genre filter, tap a song to see its pads and play it.

import { loadTrack, unlockAudio } from '../audio'
import { LIBRARY, PAD_COLOR, PAD_NAME, chartLength, type Chart, type Pad } from '../chart'
import { padIcon } from '../icons'
import { isKitConnected, onKitStatus } from '../kit'
import { stars, starText } from '../difficulty'
import { tabBar } from '../nav'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, '0')}`
const padsOf = (c: Chart) => [...new Set(c.notes.map((n) => n.pad))] as Pad[]

const songs = LIBRARY

export function songsScreen(root: HTMLElement) {
  let genre = 'All'
  let level = 0 // 0 = any number of stars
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
      <div class="levels" role="group" aria-label="Difficulty"></div>
      <ul class="song-list"></ul>
      ${tabBar('songs')}
    </div>`

  const kit = root.querySelector<HTMLElement>('#kit')!
  const genresEl = root.querySelector<HTMLElement>('.genres')!
  const levelsEl = root.querySelector<HTMLElement>('.levels')!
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
    levelsEl.innerHTML = [0, 1, 2, 3, 4, 5]
      .map((n) => `<button class="pill" data-level="${n}" aria-pressed="${n === level}"${n ? ` aria-label="${n} star${n > 1 ? 's' : ''}"` : ''}>${n ? `${n} ★` : 'Any level'}</button>`)
      .join('')
    // Easiest first, so the list reads as a path from beginner to hard.
    const shown = songs
      .filter((s) => (genre === 'All' || s.genre === genre) && (!level || stars(s) === level) && s.title.toLowerCase().includes(query.toLowerCase()))
      .sort((a, b) => stars(a) - stars(b) || a.title.localeCompare(b.title))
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
        <span class="song-stars" aria-label="Difficulty ${stars(s)} of 5">${starText(stars(s))}</span>
        <span class="song-meta">${esc(s.genre)} · ${s.bpm} BPM · ${mmss(chartLength(s))}${s.audio ? ' · ♪ music' : ''}</span>
      </button>${details}</li>`
  }

  // Listen on the screen, not root: root outlives this screen.
  root.querySelector('.songs')!.addEventListener('click', (e) => {
    const el = e.target as HTMLElement
    const g = el.closest<HTMLElement>('[data-genre]')
    const lv = el.closest<HTMLElement>('[data-level]')
    const row = el.closest<HTMLElement>('[data-song]')
    if (el.closest('[data-play]')) unlockAudio() // inside the tap, or iOS keeps audio (and the song clock) off
    else if (g) (genre = g.dataset.genre!), render()
    else if (lv) (level = Number(lv.dataset.level)), render()
    else if (row) {
      open = open === row.dataset.song ? undefined : row.dataset.song
      const audioFile = songs.find((s) => s.id === open)?.audio
      if (audioFile) void loadTrack(audioFile) // start fetching while the player reads the details
      render()
    }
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
