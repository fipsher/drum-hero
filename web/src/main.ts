// Hash routes (#/songs, #/play/<id>) work both behind the Mac's Kestrel and under a GitHub Pages subpath.

import './style.css'
import { DEMO_SONGS } from './chart'
import { connectKit } from './kit'
import { playScreen } from './screens/play'
import { songsScreen } from './screens/songs'

const app = document.querySelector<HTMLElement>('#app')!
let leave: (() => void) | undefined

function route() {
  leave?.()
  const [, screen, id] = location.hash.split('/')
  const chart = screen === 'play' ? DEMO_SONGS.find((s) => s.id === decodeURIComponent(id ?? '')) : undefined
  leave = chart ? playScreen(app, chart) : songsScreen(app)
}

addEventListener('hashchange', route)
connectKit()
route()
