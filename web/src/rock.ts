// Original rock and metal practice songs, 1–5 stars. Written for this app: styles only, no real song copied.
// Each song: sections of bars; a section starts with a crash and usually ends with a fill.

import { build, rock, times, withCrash, type Bar, type Chart } from './chart'

const H8 = 'x.x.x.x.x.x.x.x.'
const H16 = 'xxxxxxxxxxxxxxxx'
const Q = 'x...x...x...x...'
const BACK = '....x.......x...'
const HALF = '........x.......'

/** `n` bars of `bar`: crash on the first, `fill` (if any) as the last. */
const part = (n: number, bar: Bar, fill?: Bar): Bar[] =>
  fill ? [withCrash(bar), ...times(n - 2, bar), fill] : [withCrash(bar), ...times(n - 1, bar)]
const end: Bar = { crash: 'x', kick: 'x' }
const song = (id: string, title: string, genre: string, bpm: number, parts: Bar[][]): Chart =>
  build(id, title, genre, bpm, [...parts.flat(), end])

// Fills, easiest first.
const fillSnare8: Bar = { hh: 'x.x.x.x.........', snare: '....x...x.x.x.x.', kick: 'x...............' }
const fillToms8: Bar = { snare: 'x.x.............', t1: '....x.x.........', t2: '........x.x.....', t3: '............x.x.', kick: 'x.......x.......' }
const fillToms16: Bar = { snare: 'xxxx............', t1: '....xxxx........', t2: '........xxxx....', t3: '............xxxx', kick: 'x...x...x...x...' }
const fillHalf16: Bar = { hh: 'x.x.x.x.', snare: '....x...xxxx....', t3: '............xxxx', kick: 'x.......x...x...' }
const fillDouble: Bar = { snare: 'x.x.x.x.........', t1: '........x.x.....', t3: '............x.x.', kick: 'xxxxxxxxxxxxxxxx' }
const fillTriplet: Bar = { snare: 'xxx.........', t1: '...xxx......', t2: '......xxx...', t3: '.........xxx', kick: 'x..x..x..x..' }

// Grooves.
const rockKick3: Bar = { hh: H8, snare: BACK, kick: 'x.......x.x.....' }
const rideRock: Bar = { ride: H8, snare: BACK, kick: 'x.......x.......' }
const quarterHats: Bar = { hh: Q, snare: BACK, kick: 'x.......x.......' }
const halfTime: Bar = { hh: H8, snare: HALF, kick: 'x.........x.....' }
const floorTom: Bar = { t3: H8, snare: BACK, kick: 'x.......x.......' }

const pushKick: Bar = { hh: H8, snare: BACK, kick: 'x.....x.x.......' }
const syncKick: Bar = { hh: H8, snare: BACK, kick: 'x..x..x...x.....' }
const drivingKick: Bar = { hh: H8, snare: BACK, kick: 'x.x.....x.x.....' }
const stompClap: Bar = { hh: Q, snare: BACK, kick: 'x...x...x...x...' }
const tribal: Bar = { t3: H8, t1: '..x.......x.....', snare: BACK, kick: 'x..x....x..x....' }

const hats16: Bar = { hh: H16, snare: BACK, kick: 'x......x.x......' }
const punk: Bar = { hh: H8, snare: '..x...x...x...x.', kick: 'x...x...x...x...' }
const punkCrash: Bar = { crash: Q, snare: '..x...x...x...x.', kick: 'x.x.x.x.x.x.x.x.' }
const hardDrive: Bar = { hh: H8, snare: BACK, kick: 'x.x...x.x.x...x.' }
const altSync: Bar = { hh: H8, snare: BACK, kick: 'x..x..x...xx..x.' }

const gallop: Bar = { ride: Q, snare: BACK, kick: 'x.xxx.xxx.xxx.xx' }
const industrial: Bar = { hh: H8, snare: BACK, kick: 'xxxx..xxxxxx..xx' }
const numetal: Bar = { hh: H8, snare: HALF, kick: 'xx.x.xx...xx.x..' }
const skank: Bar = { hh: H8, snare: '.x.x.x.x.x.x.x.x', kick: 'x.x.x.x.x.x.x.x.' }
const skank16: Bar = { ride: H8, snare: '..x...x...x...x.', kick: 'x.x.x.x.x.x.x.x.' }
const chorusDouble: Bar = { crash: Q, snare: BACK, kick: H16 }

const doubleKick: Bar = { ride: Q, snare: BACK, kick: H16 }
const blast: Bar = { ride: H8, snare: '.x.x.x.x.x.x.x.x', kick: 'x.x.x.x.x.x.x.x.' }
const hammerBlast: Bar = { crash: H8, snare: H8, kick: H8 }
const gallopDouble: Bar = { crash: Q, snare: BACK, kick: 'xxxxxxxxx.xxx.xx' }

/** Songs with the stars they were written for (a test checks the score agrees). */
export const ROCK_SONGS: [Chart, number][] = [
  // ★ steady 8ths, slow to mid tempo
  [song('gravel-road', 'Gravel Road', 'Rock', 84, [part(8, rock, fillSnare8), part(8, rideRock, fillSnare8), part(8, rock, fillToms8), part(8, rideRock)]), 1],
  [song('lantern-hill', 'Lantern Hill', 'Rock', 72, [part(4, quarterHats), part(8, halfTime, fillSnare8), part(8, rock, fillToms8), part(8, halfTime)]), 1],
  [song('paper-kings', 'Paper Kings', 'Hard rock', 92, [part(8, rockKick3, fillSnare8), part(8, rockKick3, fillToms8), part(8, rideRock, fillSnare8), part(8, rockKick3)]), 1],
  [song('rust-belt-anthem', 'Rust Belt Anthem', 'Hard rock', 88, [part(8, quarterHats, fillSnare8), part(8, rock, fillSnare8), part(8, quarterHats, fillToms8), part(8, rock)]), 1],
  [song('open-road-hymn', 'Open Road Hymn', 'Rock', 80, [part(8, floorTom, fillSnare8), part(8, rock, fillToms8), part(8, floorTom), part(8, rock)]), 1],

  // ★★ busier kick, faster tempo, tom fills
  [song('neon-riot', 'Neon Riot', 'Rock', 118, [part(8, stompClap, fillToms8), part(8, pushKick, fillToms8), part(8, stompClap, fillToms8), part(8, pushKick)]), 2],
  [song('broken-compass', 'Broken Compass', 'Alt rock', 110, [part(8, syncKick, fillToms8), part(8, pushKick, fillToms8), part(8, syncKick, fillToms8), part(8, rideRock)]), 2],
  [song('midnight-engine', 'Midnight Engine', 'Hard rock', 124, [part(8, drivingKick, fillToms8), part(8, rockKick3, fillToms8), part(8, drivingKick, fillToms8), part(8, drivingKick)]), 2],
  [song('concrete-bloom', 'Concrete Bloom', 'Alt rock', 112, [part(8, tribal, fillToms8), part(8, pushKick, fillToms8), part(8, tribal, fillToms8), part(8, pushKick)]), 2],
  [song('porch-light-parade', 'Porch Light Parade', 'Rock', 120, [part(8, pushKick, fillToms8), part(8, stompClap, fillToms8), part(8, syncKick, fillToms8), part(8, stompClap)]), 2],

  // ★★★ 16th hats, punk speed, 16th fills
  [song('static-highway', 'Static Highway', 'Punk', 168, [part(8, punk, fillToms8), part(8, punk, fillToms8), part(8, punkCrash, fillToms8), part(8, punk)]), 3],
  [song('wildfire-season', 'Wildfire Season', 'Alt rock', 104, [part(8, hats16, fillToms16), part(8, altSync, fillToms16), part(8, hats16, fillHalf16), part(8, altSync)]), 3],
  [song('iron-kettle', 'Iron Kettle', 'Hard rock', 140, [part(8, hardDrive, fillToms16), part(8, drivingKick, fillToms16), part(8, hardDrive, fillToms16), part(8, hardDrive)]), 3],
  [song('salt-flats-sprint', 'Salt Flats Sprint', 'Punk', 158, [part(8, punk, fillToms8), part(8, punkCrash, fillToms8), part(8, punk, fillToms16), part(8, punkCrash)]), 3],
  [song('hollow-signal', 'Hollow Signal', 'Metal', 118, [part(8, altSync, fillHalf16), part(8, hats16, fillToms16), part(8, altSync, fillToms16), part(8, hats16)]), 3],

  // ★★★★ gallops, double-kick bursts, thrash
  [song('thunder-valve', 'Thunder Valve', 'Metal', 150, [part(8, gallop, fillToms16), part(8, hardDrive, fillDouble), part(8, gallop, fillToms16), part(8, chorusDouble)]), 4],
  [song('steel-orchard', 'Steel Orchard', 'Metal', 120, [part(8, industrial, fillToms16), part(8, stompClap, fillDouble), part(8, industrial, fillToms16), part(8, industrial)]), 4],
  [song('cracked-pavement', 'Cracked Pavement', 'Metal', 132, [part(8, numetal, fillHalf16), part(8, industrial, fillDouble), part(8, numetal, fillToms16), part(8, numetal)]), 4],
  [song('red-line-fever', 'Red Line Fever', 'Metal', 160, [part(8, skank, fillToms8), part(8, punk, fillToms16), part(8, skank, fillToms8), part(8, skank)]), 4],
  [song('scrap-metal-choir', 'Scrap Metal Choir', 'Metal', 140, [part(8, skank16, fillToms16), part(8, chorusDouble, fillDouble), part(8, skank16, fillToms16), part(8, chorusDouble)]), 4],

  // ★★★★★ continuous double kick, blast beats
  [song('avalanche-protocol', 'Avalanche Protocol', 'Metal', 176, [part(8, doubleKick, fillDouble), part(8, gallopDouble, fillToms16), part(8, doubleKick, fillDouble), part(8, doubleKick)]), 5],
  [song('voltage-drift', 'Voltage Drift', 'Metal', 200, [part(8, blast, fillToms16), part(8, doubleKick, fillDouble), part(8, hammerBlast, fillToms16), part(8, blast)]), 5],
  [song('cold-furnace', 'Cold Furnace', 'Metal', 168, [part(8, gallopDouble, fillDouble), part(8, doubleKick, fillToms16), part(8, gallopDouble, fillDouble), part(8, doubleKick)]), 5],
  [song('slag-heap', 'Slag Heap', 'Metal', 160, [part(8, doubleKick, fillTriplet), part(8, industrial, fillDouble), part(8, doubleKick, fillToms16), part(8, gallopDouble)]), 5],
  [song('gearbox-fury', 'Gearbox Fury', 'Metal', 210, [part(8, hammerBlast, fillToms16), part(8, blast, fillDouble), part(8, hammerBlast, fillToms16), part(8, blast)]), 5],
]
