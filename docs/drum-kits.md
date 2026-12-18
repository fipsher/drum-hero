# Recorded drum kits: where they come from

The recorded presets in Setup (Drum sounds → Recorded) are 12 one-shots per kit in `web/public/kits/<id>/`,
one per voice in `web/src/drums.ts` (`kick snare rim hhClosed hhOpen hhPedal t1 t2 t3 crash ride bell`).
Each folder has a README with its source and license. They ship in the static build (GitHub Pages too), so
**only CC0, public-domain or CC-BY kits**; a CC-BY kit also gets a credit line in Setup (`CREDITS` in `screens/setup.ts`).

## Sources

All from the SFZ Instruments GitHub organization (https://github.com/sfzinstruments; catalogue: https://sfzinstruments.github.io/drums).
Samples sit in the repos as plain files, so only the few needed are downloaded (never the full 0.1–2.3 GB kits).

| id | Kit | Author | License | SFZ program used | Note map (voice ← note) |
|---|---|---|---|---|---|
| big-rusty | Big Rusty Drums | Karoryfer Samples | CC0 | hand-picked (below) | — |
| sm | SM Drums | Scott McLean, Tod Stillwell, Suleiman Ali | Public domain (per the catalogue; repo has no license file) | `Programs/SM_Drums_kit.sfz` | GM, but rim 39, pedal 50, crash 56 (16"), ride 62 / bell 63 (20") |
| virtuosity | Virtuosity Drums | Versilian Studios + Karoryfer | CC0 | `Programs/01-basic-kit.sfz` | GM; 2 toms only: t2 = t3 = 41, t3 pitched ×0.82 |
| unruly | Unruly Drums | Karoryfer Samples | CC0 | `Programs/01-kit-sticks.sfz` | GM; toms 47 / 45 / 41 |
| swirly | Swirly Drums | Karoryfer Samples | CC0 | `Programs/Basic_kit.sfz` | GM; toms 47 / 45 / 41; no bell |
| gogodze | Gogodze Phu Vol II | Karoryfer Samples | CC0 | `Programs/Kit.sfz` | GM; toms 45 / 43 / 41; no crash, ride, bell |
| naked | Naked Drums | Wilkinson Audio | **CC BY 4.0** | `Wilkinson Audio/Naked Drums/User/Naked Drums GM.sfz` | GM; toms 48 / 47 / 43 |
| muldjord | MuldjordKit | Lars Muldjord / DrumGizmo | **CC BY 4.0** | `DrumGizmo/MuldjordKit/Stereo/DrumGizmo MuldjordKit.sfz` | GM; toms 48 / 47 / 41; no rim, no pedal; skip `Trigger` mic |

GM = 36 kick, 38 snare, 40 rim, 42 / 46 / 44 hi-hat closed / open / pedal, 48 / 45 / 43 toms, 49 crash, 51 ride, 53 bell
(the TD-1 defaults). A sound a kit lacks is listed in its preset's `missing` and plays the Acoustic synth.

Big Rusty (`karoryfer.big-rusty-drums`) was picked by hand from `Samples/`: kick_24/kick, snare_14/center and /rimshot,
hihat_14/cl, /open, /chik, tom_14 / tom_15 / tom_18 center, crash_17/cr, ride_22/rd and /bl; velocity layer at 75 % of
the range, rr1; close mic 1.0 + overhead 0.5 (cymbals: overhead 1.0 + close 0.6–0.8; snare bottom 0.3–0.4).

Looked at and left out: Salamander, Sam's Sonor (CC-BY-SA), Frankensnare (snares only), DRS Kit (stereo program
resolved to nothing; could be added), TKDrums G1 / L1 (freemium), Caveman Cosmonaut (a synth).

## How a kit is built

Scripts in `tools/kits/` (stdlib Python + macOS `afconvert`):

1. Fetch only the SFZ text of the repo:
   `git clone --filter=blob:none --no-checkout --depth 1 https://github.com/sfzinstruments/<repo>` then
   `git sparse-checkout set --no-cone '*.sfz' '*.txt' '*.md' 'LICENSE*'` and `git checkout`.
2. Add the kit to `KITS` in `build_kits.py` (repo, program, note map, `skip`, `hh` CC convention), then
   `python3 -I build_kits.py <clones dir> <out dir> <cache dir> <id>`. Check its output: `NOTHING on note N` means a
   wrong note, a key switch or a CC condition. Hi-hat openness is CC4: most kits read 127 = closed; Karoryfer kits read
   127 = open (`HH_KARORYFER`).
3. `sfz.py` resolves `#define`, `#include`, `<control>/<global>/<master>/<group>/<region>`, `set_cc`/`set_hdcc`,
   `locc`/`hicc`, `sw_last` = `sw_default`; it picks velocity 100, `seq_position` 1, random 0, and skips `*silence`.
   `build_kits.py` sums every mic region with its volumes, mixes to mono, trims the start (attack within ~6 ms),
   cuts the tail at −60 dB (max per voice), fades and normalizes (cymbals quieter than drums), writes FLAC.
4. `python3 -I readmes.py <out dir>` writes each README; copy the folder to `web/public/kits/` and add the preset in
   `drums.ts` (`recorded(id, name, missing)`); CC-BY → also `CREDITS` in `screens/setup.ts`.
