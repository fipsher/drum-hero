// Storage on the Mac (`/api`, see protocol.md). Only reachable in connected mode; every call degrades to "nothing".

/** Same-origin backend: served by the Mac (or Vite proxying to it) over plain http. Never on GitHub Pages. */
const hasBackend = () => location.protocol === 'http:'

export async function getJson<T>(path: string): Promise<T | undefined> {
  if (!hasBackend()) return undefined
  try {
    const res = await fetch(`./api/${path}`, { signal: AbortSignal.timeout(2000) })
    return res.ok ? ((await res.json()) as T) : undefined
  } catch {
    return undefined // Mac app not running: standalone
  }
}

export function putJson(path: string, body: unknown) {
  if (!hasBackend()) return
  fetch(`./api/${path}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(
    () => {}, // offline: the local copy still has it, and the next save sends everything
  )
}
