# Song editor: design

Fix a song that is wrong (a missing kick, a snare in the wrong place, a fill read badly from the sheet) without leaving the app, by comparing it against the original drum sheet.

## Where

- **Edit on iPad and laptop** (the Mac window or a browser). The editor is the Sheet view (VexFlow notation) made editable; no separate grid editor.
- **Phone: no editor.** The pause sheet gets **Flag this bar**. Flagged bars are stored in the doc `flags`: `{ "<song id>": [17, 18] }`. The editor opens at the first flagged bar, and "Next flag" jumps between them. A bar's flag clears when the song is saved with that bar changed, or with the flag's ✕.
- **Standalone (GitHub Pages): no editor**, nothing to save to. Edit buttons are hidden when there is no backend.
- Ways in: **Edit** on a song in the Songs page (opens at bar 1, or the first flag); **Edit here** in Play's pause sheet on iPad/laptop (opens at the paused bar). The editor shows on screens ≥ 700 px wide; narrower screens see Flag only.

## Screen

Top to bottom:

1. **Header:** back, title, "Bar 17 · 3 changes", Undo, Redo, Save.
2. **Original sheet strip:** the source sheet image, cropped to the line that holds the bars being edited, so the two are read bar against bar. Drag to pan, pinch / ⌘-scroll to zoom, collapse with Hide. Songs with no saved sheet show **Add sheet image** (pick image files; they are saved with the song) and the strip then pans freely without following.
3. **Your song:** the notation, one line of 4 bars, current bars tinted. Wider screens may fit more bars per line, like the Sheet view.
4. **Toolbar:** previous / next line, Play from here, Loop bar, Record bar, Grid (1/8, 1/16, triplet).

Pressing back with unsaved changes asks "Discard changes?".

## Editing notes

- **Click / tap an empty slot** on the staff: adds a note there. The vertical position picks the pad by the drum key the Sheet view uses (bottom space kick, a4 t3, c5 snare, d5 t2, e5 t1, f5 ride, g5 hh, a5 crash). The horizontal position snaps to the current grid.
- **Double-click / double-tap a note:** removes it.
- **Hover (mouse):** a faded ghost note and the pad name show where a click lands.
- **Click / tap a note** selects it and opens a popover with
  - **Pad:** move the note to another pad (same time).
  - **Articulation**, options per pad:

    | Pad | Options |
    |---|---|
    | hh | closed (none), open, half, foot, accent |
    | snare | normal (none), ghost, accent, rim, xstick, flam |
    | ride | bow (none), bell, accent |
    | crash | normal (none), choke, accent |
    | kick, toms | normal (none), accent |

  - **Delete.**
- **Shift + an articulation** arms it as a brush: every note clicked next gets it, until Esc.
- **Keys (laptop):** ←/→ bar, Space play from here, L loop bar, R record bar, ⌘Z undo, ⇧⌘Z redo, ⌘S save; while a note is selected, letters act on it instead (Esc deselects): O open, H half, P foot, A accent, G ghost, R rim, X xstick, F flam, B bell, K choke, N none, Delete.
- **Undo** keeps every edit since the editor opened.

## Play, loop, record

- **Play from here / Loop bar** use the existing song clock, music (audio or YouTube) and metronome. Loop repeats the current bar until stopped.
- **Record bar:** one bar count-in, then the bar loops; hits from the kit (Mac connected), the pad buttons that show while recording or the keyboard pads replace that bar's notes when you press Stop or after 4 passes, from the last full pass. Hits snap to the current grid at the calibrated offset. Articulations are not recorded (open hh comes in as plain hh); set them afterwards. Undo reverts a recording as one step.

## Song file

New optional field on a note: `art`.

```json
{ "time": 2400, "pad": "hh", "art": "open" }
```

- Values: `open` `half` `foot` `accent` `ghost` `rim` `xstick` `flam` `bell` `choke`. Absent = plain hit. An unknown value is ignored (drawn plain).
- **Display only.** Judging stays pad + timing.
  - Sheet: open `o` above, half `ø`, foot x below the staff, accent `>`, ghost in brackets, rim and xstick special heads, flam a grace note, bell diamond head, choke `'`.
  - Highway and tabs: open hh hollow ring, ghost smaller and dimmer, accent bigger; others drawn plain.
- New optional song field: `"edited": true`, set by Save. The `.mid` import (`SongImport.cs`) does not rebuild a song with `edited`, even when the .mid changes; it logs that it skipped it. Delete the json to re-import.
- `protocol.md` documents `art`, `edited`, `flags`, the sheet folder and the sheet endpoints.

## Save

- `PUT /api/songs/{id}` as today, with `edited: true`.
- Before replacing a song, the backend copies the previous file to `songs/<id>.json.bak` (one backup, the version before the last save). Not `*.json`, so it never appears in the song list.

## Original sheet

The drum-sheet skill already crops each staff line and knows its bar numbers. It also saves:

```
sheets/<id>.json          transcription (exists today)
sheets/<id>/page-1.png …  the sheet images as given
sheets/<id>/lines.json    [{ "page": 1, "x": 0, "y": 412, "w": 1920, "h": 105, "firstBar": 17, "lastBar": 20 }, …]
```

`firstBar` / `lastBar` are the sheet's own bar numbers, which are the song's (bar 1 = the first bar after the count-in), so the editor finds the line for a bar directly.

New backend calls (storage only, like the song audio endpoint):

| Call | Does |
|------|------|
| `GET /api/sheets/{id}/{file}` | A file from `sheets/<id>/`: `lines.json` or `.png` `.jpg` `.jpeg` `.webp`; 404 otherwise. |
| `PUT /api/sheets/{id}/{file}` | Saves an image (≤ 10 MB) for Add sheet image. |

`GET /api/sheets/{id}/lines.json` 404 → the strip shows the images for free panning, or Add sheet image when there are none. The editor lists images by `lines.json` pages, or by `page-1…` until a 404 when there is no map.

The skill also stops folding articulations: open/half/foot hi-hat, ghost, accent, rim, cross-stick, flam, bell and choke go into the transcription and the built chart as `art`. The `.mid` import maps 46 → hh open, 44 → hh foot, 40 → snare rim, 53 → ride bell.

Real sheets are copyrighted: they stay in the data folder like songs, never in the repo or on GitHub Pages.

## Code

- `web/src/edit.ts`: pure editing on a chart: slot from a staff point (bar, grid step, pad), toggle, move pad, set art, replace a bar from recorded hits (snap), undo stack. No DOM.
- `web/src/screens/editor.ts`: the screen; reuses `SheetView` for drawing (extended to draw `art`, a selection, a hover ghost and to report click positions) and the existing clock, music and metronome.
- `web/src/chart.ts`: `art` and `edited` in the types and in the shape check.
- `tabs.ts`, highway drawing: the art hints.
- Server: `.bak` copy in the song PUT; sheet GET/PUT.
- `SongImport.cs`: skip `edited`; map articulation notes.
- Skill: save images and `lines.json`; keep articulations.

## Tests

- Vitest (`edit.test.ts`): staff point → slot for each pad and grid; toggle add/remove; move pad; art set/clear; record replace with snapping and offset; undo/redo; chart with `art` round-trips through the shape check; unknown `art` ignored.
- xUnit: `.bak` written before replace; sheet file name checks; import skips `edited`; 46/44/40/53 mapping.

## Build order

1. Editor: Sheet view editing, popover, articulations (song file, all three views), Save with backup and `edited`, Flag this bar.
2. Original sheet strip (skill output, endpoints, Add sheet image) and Record bar.

## Not in scope

Judging articulations or velocity; editing tempo changes or time signatures per bar; copy/paste of bars; editing on the phone.
