// Scaffold: proves the kit → Mac → phone path. Flashes the screen on every hit and shows the last one.

type Hit = { type: 'hit'; note: number; velocity: number; t: number }

const canvas = document.querySelector<HTMLCanvasElement>('#game')!
const status = document.querySelector<HTMLDivElement>('#status')!
const ctx = canvas.getContext('2d')!

let lastHit: Hit | undefined
let flashUntil = 0

function connect() {
  // An https page (GitHub Pages) cannot open ws:// to the LAN, so that copy runs standalone.
  if (location.protocol !== 'http:') {
    status.textContent = 'Standalone mode (no kit)'
    return
  }
  const ws = new WebSocket(`ws://${location.host}/ws`)
  ws.onopen = () => (status.textContent = 'Connected')
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data)
    if (msg.type === 'hit') {
      lastHit = msg
      flashUntil = performance.now() + 80
    }
  }
  ws.onclose = () => {
    status.textContent = 'Disconnected, retrying…'
    setTimeout(connect, 1000)
  }
}

function frame(now: number) {
  const dpr = devicePixelRatio
  if (canvas.width !== innerWidth * dpr) {
    canvas.width = innerWidth * dpr
    canvas.height = innerHeight * dpr
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = now < flashUntil ? '#f5a623' : '#111'
  ctx.fillRect(0, 0, innerWidth, innerHeight)
  if (lastHit) {
    ctx.fillStyle = '#eee'
    ctx.font = '32px system-ui'
    ctx.textAlign = 'center'
    ctx.fillText(`note ${lastHit.note}  vel ${lastHit.velocity}`, innerWidth / 2, innerHeight / 2)
  }
  requestAnimationFrame(frame)
}

connect()
requestAnimationFrame(frame)
