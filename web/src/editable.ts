// Who may edit a song: the editor saves to the Mac, needs room (iPad or laptop), and can't change songs built into the app.

import { hasBackend } from './api'
import { DEMO_SONGS, GROOVES, type Chart } from './chart'
import { ROCK_SONGS } from './rock'

const BUILT_IN = new Set([...DEMO_SONGS, ...GROOVES, ...ROCK_SONGS.map(([c]) => c)].map((c) => c.id))

export const isBuiltIn = (id: string) => BUILT_IN.has(id)
export const canEdit = (c: Chart) => hasBackend() && !isBuiltIn(c.id) && matchMedia('(min-width: 700px)').matches
