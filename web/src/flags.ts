// Bars flagged as wrong while playing (often on the phone), to fix later in the editor. Stored on the Mac: doc `flags`.

import { getJson, putJson } from './api'

export type Flags = Record<string, number[]>

let flags: Flags = {}

export const withFlag = (f: Flags, id: string, bar: number): Flags => ({
  ...f,
  [id]: [...new Set([...(f[id] ?? []), bar])].sort((a, b) => a - b),
})

export function withoutFlags(f: Flags, id: string, bars: number[]): Flags {
  const { [id]: mine = [], ...rest } = f
  const left = mine.filter((b) => !bars.includes(b))
  return left.length ? { ...rest, [id]: left } : rest
}

export const flagsOf = (id: string) => flags[id] ?? []

export function flagBar(id: string, bar: number) {
  flags = withFlag(flags, id, bar)
  putJson('docs/flags', flags)
}

export function unflagBars(id: string, bars: number[]) {
  if (!bars.some((b) => flagsOf(id).includes(b))) return
  flags = withoutFlags(flags, id, bars)
  putJson('docs/flags', flags)
}

export async function loadFlags() {
  const r = await getJson<Record<string, unknown>>('docs/flags')
  if (r && typeof r === 'object')
    flags = Object.fromEntries(Object.entries(r).filter(([, v]) => Array.isArray(v) && v.every(Number.isInteger))) as Flags
}
