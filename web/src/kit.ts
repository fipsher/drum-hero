// Connection to the Mac app: receives every kit hit over the WebSocket. Never assumes the backend exists.

import { NOTE_TO_PAD, type Pad } from './chart'

/** Message from the Mac, see protocol.md. `t` is the Mac's own clock; not used on the phone yet. */
type HitMessage = { type: 'hit'; note: number; velocity: number; t: number }

let connected = false
const statusListeners = new Set<(connected: boolean) => void>()
const hitListeners = new Set<(pad: Pad, arrivedAt: number) => void>()

export const isKitConnected = () => connected

export function onKitStatus(fn: (connected: boolean) => void) {
  statusListeners.add(fn)
  return () => statusListeners.delete(fn)
}

/** `arrivedAt` = performance.now() when the message arrived. */
export function onKitHit(fn: (pad: Pad, arrivedAt: number) => void) {
  hitListeners.add(fn)
  return () => hitListeners.delete(fn)
}

function setConnected(value: boolean) {
  if (connected === value) return
  connected = value
  statusListeners.forEach((fn) => fn(value))
}

export function connectKit() {
  // An https page (GitHub Pages) cannot open ws:// to the LAN, so that copy runs standalone.
  if (location.protocol !== 'http:') return
  const ws = new WebSocket(`ws://${location.host}/ws`)
  ws.onopen = () => setConnected(true)
  ws.onmessage = (e) => {
    const arrivedAt = performance.now()
    const msg = JSON.parse(e.data) as HitMessage
    const pad = msg.type === 'hit' ? NOTE_TO_PAD[msg.note] : undefined
    if (pad) hitListeners.forEach((fn) => fn(pad, arrivedAt))
  }
  ws.onclose = () => {
    setConnected(false)
    setTimeout(connectKit, 1000)
  }
}
