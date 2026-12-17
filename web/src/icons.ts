// Pad icons (stroke SVG, colored by `currentColor`), same drawings as the design canvas.

import type { Pad } from './chart'

const PATHS: Record<Pad, string> = {
  kick: '<circle cx="12" cy="11" r="8"/><circle cx="12" cy="11" r="3"/><path d="M6 17l-2 4M18 17l2 4M12 19v3"/>',
  snare: '<ellipse cx="12" cy="8" rx="8" ry="2.6"/><path d="M4 8v7c0 1.4 3.6 2.6 8 2.6s8-1.2 8-2.6V8"/><path d="M7 10.4v6.4M12 10.6v7M17 10.4v6.4"/><path d="M15 2l-4 5M20 3l-6 4"/>',
  hh: '<ellipse cx="12" cy="6" rx="9" ry="1.6"/><ellipse cx="12" cy="9.5" rx="9" ry="1.6"/><path d="M12 11v10M8 22h8M12 4.4V2"/>',
  t1: '<ellipse cx="12" cy="9" rx="5.5" ry="2"/><path d="M6.5 9v5c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2V9"/><path d="M12 16v6"/>',
  t2: '<ellipse cx="12" cy="7" rx="7.5" ry="2.4"/><path d="M4.5 7v7.5c0 1.3 3.4 2.4 7.5 2.4s7.5-1.1 7.5-2.4V7"/><path d="M12 17v5"/>',
  t3: '<ellipse cx="12" cy="5" rx="8.5" ry="2.6"/><path d="M3.5 5v11c0 1.4 3.8 2.6 8.5 2.6s8.5-1.2 8.5-2.6V5"/><path d="M5 18l-1 4M19 18l1 4M12 18.6V22"/>',
  crash: '<path d="M2.5 12.5 21 7"/><path d="M3 12.3c3 1.6 13-1.4 17.8-5.1"/><path d="M12 10v12M8 22h8"/><path d="M5 5l1.5 2M9 2.5l.5 2.5M3 8.5l2 .5"/>',
  ride: '<ellipse cx="12" cy="9" rx="10" ry="2.4"/><path d="M9.5 8.6c0-1.8 1.1-2.8 2.5-2.8s2.5 1 2.5 2.8"/><path d="M12 11.4V22M8 22h8"/>',
}

export const padIcon = (pad: Pad, size = 22) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[pad]}</svg>`
