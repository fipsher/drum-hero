// The last finished (or ended) run, handed from Play to Results. In memory only: a reload loses it.

import type { Chart } from './chart'
import type { Judge } from './judge'

export type Run = { chart: Chart; judge: Judge; rate: number }

let last: Run | undefined

export const lastRun = () => last
export const setLastRun = (run: Run) => (last = run)
