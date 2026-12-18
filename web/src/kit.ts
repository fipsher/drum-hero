// Connection to the Mac app: receives every kit hit over the WebSocket and keeps the clocks in sync.
// Never assumes the backend exists.

import { NOTE_TO_PAD, type Pad } from './chart'
import { ClockSync } from './clocksync'

/** Messages from the Mac, see protocol.md. */
type MacMessage =
  | { type: 'hit'; note: number; pad?: Pad | null; velocity: number; t: number }
  | { type: 'pong'; id: number; t: number }

const PING_MS = 2000

let connected = false
const sync = new ClockSync()
const statusListeners = new Set<(connected: boolean) => void>()
const hitListeners = new Set<(pad: Pad, at: number, note: number, velocity: number) => void>()

export const isKitConnected = () => connected
/** Wi-Fi round trip to the Mac and its jitter (ms), once measured. */
export const kitLatency = () => sync.latency

export function onKitStatus(fn: (connected: boolean) => void) {
  statusListeners.add(fn)
  return () => void statusListeners.delete(fn)
}

/** `at` = performance.now() time of the hit: the Mac's stamp mapped to this clock, else arrival time. */
export function onKitHit(fn: (pad: Pad, at: number, note: number, velocity: number) => void) {
  hitListeners.add(fn)
  return () => void hitListeners.delete(fn)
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
  const sent = new Map<number, number>()
  let nextId = 0
  let timer = 0
  const ping = () => {
    if (ws.readyState !== WebSocket.OPEN) return
    sent.set(++nextId, performance.now())
    ws.send(JSON.stringify({ type: 'ping', id: nextId }))
    if (sent.size > 10) sent.delete(sent.keys().next().value!) // lost pongs
  }
  ws.onopen = () => {
    sync.reset() // the Mac app may have restarted: its clock starts over
    setConnected(true)
    for (let i = 0; i < 5; i++) setTimeout(ping, i * 150) // a quick burst to lock on, then keep it fresh
    timer = setInterval(ping, PING_MS)
  }
  ws.onmessage = (e) => {
    const arrivedAt = performance.now()
    const msg = JSON.parse(e.data) as MacMessage
    if (msg.type === 'pong') {
      const at = sent.get(msg.id)
      if (at !== undefined) sent.delete(msg.id), sync.add(at, arrivedAt, msg.t)
    } else if (msg.type === 'hit') {
      // The Mac maps notes (storage, editable); older Mac builds don't send `pad`.
      const pad = msg.pad === undefined ? NOTE_TO_PAD[msg.note] : msg.pad
      const at = sync.toPhone(msg.t, arrivedAt)
      if (pad) hitListeners.forEach((fn) => fn(pad, at, msg.note, msg.velocity))
    }
  }
  ws.onclose = () => {
    clearInterval(timer)
    setConnected(false)
    setTimeout(connectKit, 1000)
  }
}
