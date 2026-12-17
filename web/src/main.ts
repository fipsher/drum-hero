// Hash routes work both behind the Mac's Kestrel and under a GitHub Pages subpath:
// #/songs, #/play/<id>, #/practice/<id>/<bar>, #/results

import './style.css'
import { DEMO_SONGS } from './chart'
import { connectKit } from './kit'
import { playScreen } from './screens/play'
import { practiceScreen } from './screens/practice'
import { resultsScreen } from './screens/results'
import { songsScreen } from './screens/songs'

const app = document.querySelector<HTMLElement>('#app')!
let leave: (() => void) | undefined

function route() {
  leave?.()
  const [, screen, id, bar] = location.hash.split('/')
  const chart = DEMO_SONGS.find((s) => s.id === decodeURIComponent(id ?? ''))
  if (screen === 'play' && chart) leave = playScreen(app, chart)
  else if (screen === 'practice' && chart) leave = practiceScreen(app, chart, Number(bar) || 1)
  else if (screen === 'results') leave = resultsScreen(app)
  else leave = songsScreen(app)
}

addEventListener('hashchange', route)
connectKit()
route()
