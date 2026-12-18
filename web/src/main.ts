// Hash routes work both behind the Mac's Kestrel and under a GitHub Pages subpath:
// #/songs, #/grooves, #/setup, #/calibrate, #/play/<id>, #/practice/<id>/<bar>, #/edit/<id>/<bar>, #/results

import './style.css'
import { getJson } from './api'
import { loadFlags } from './flags'
import { LIBRARY, addSongs, findChart } from './chart'
import { ROCK_SONGS } from './rock'
import { connectKit, onKitHit } from './kit'
import { playHit, unlockDrums } from './drums'
import { playScreen } from './screens/play'
import { calibrateScreen } from './screens/calibrate'
import { editorScreen } from './screens/editor'
import { groovesScreen } from './screens/grooves'
import { practiceScreen } from './screens/practice'
import { resultsScreen } from './screens/results'
import { setupScreen } from './screens/setup'
import { songsScreen } from './screens/songs'
import { loadSongOffsets, syncProgress } from './stage'

const app = document.querySelector<HTMLElement>('#app')!
let leave: (() => void) | undefined

function route() {
  leave?.()
  const [, screen, id, bar] = location.hash.split('/')
  const chart = findChart(decodeURIComponent(id ?? ''))
  if (screen === 'play' && chart) leave = playScreen(app, chart)
  else if (screen === 'practice' && chart) leave = practiceScreen(app, chart, Number(bar) || 1)
  else if (screen === 'edit' && chart) leave = editorScreen(app, chart, Number(bar) || 1)
  else if (screen === 'results') leave = resultsScreen(app)
  else if (screen === 'grooves') leave = groovesScreen(app)
  else if (screen === 'setup') leave = setupScreen(app)
  else if (screen === 'calibrate') leave = calibrateScreen(app)
  else leave = songsScreen(app)
}

LIBRARY.push(...ROCK_SONGS.map(([c]) => c))
addEventListener('hashchange', route)
connectKit()
// Drum sounds for every kit hit, on every screen. iOS only allows sound after a tap or key.
onKitHit((pad, _at, note, velocity) => playHit(pad, note, velocity))
addEventListener('pointerdown', unlockDrums, { capture: true })
addEventListener('keydown', unlockDrums, { capture: true })
// Connected mode: the Mac's songs and progress first (2 s at most). Standalone: nothing to wait for.
void Promise.all([getJson<unknown[]>('songs').then((s) => Array.isArray(s) && addSongs(s)), syncProgress(), loadSongOffsets(), loadFlags()]).finally(route)
