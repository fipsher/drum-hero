// Hash routes work both behind the Mac's Kestrel and under a GitHub Pages subpath:
// #/songs, #/grooves, #/setup, #/calibrate, #/play/<id>, #/practice/<id>/<bar>, #/results

import './style.css'
import { findChart } from './chart'
import { connectKit } from './kit'
import { playScreen } from './screens/play'
import { calibrateScreen } from './screens/calibrate'
import { groovesScreen } from './screens/grooves'
import { practiceScreen } from './screens/practice'
import { resultsScreen } from './screens/results'
import { setupScreen } from './screens/setup'
import { songsScreen } from './screens/songs'

const app = document.querySelector<HTMLElement>('#app')!
let leave: (() => void) | undefined

function route() {
  leave?.()
  const [, screen, id, bar] = location.hash.split('/')
  const chart = findChart(decodeURIComponent(id ?? ''))
  if (screen === 'play' && chart) leave = playScreen(app, chart)
  else if (screen === 'practice' && chart) leave = practiceScreen(app, chart, Number(bar) || 1)
  else if (screen === 'results') leave = resultsScreen(app)
  else if (screen === 'grooves') leave = groovesScreen(app)
  else if (screen === 'setup') leave = setupScreen(app)
  else if (screen === 'calibrate') leave = calibrateScreen(app)
  else leave = songsScreen(app)
}

addEventListener('hashchange', route)
connectKit()
route()
