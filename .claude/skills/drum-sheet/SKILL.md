---
name: drum-sheet
description: Turns a drum sheet (images of drum notation, Songsterr / Guitar Pro style) plus a YouTube link into a Drum Hero song file with the video synced to the notes. Use when the user shares a drum sheet, drum tab or score screenshot and wants it playable in the game, or asks to (re)sync a song's YouTube video.
---

# Drum sheet → Drum Hero song

Input: one or more images of a drum sheet, a song title/artist, a YouTube link.
Output: `songs/<id>.json` (format: `protocol.md` → "Song file") with `youtube: {id, startMs}` and notes timed to the record.

Tools: `drumsheet.py` next to this file (stdlib Python; `sync` needs `yt-dlp` and `ffmpeg`).

```bash
S=.claude/skills/drum-sheet/drumsheet.py
python3 $S build data/sheets/<id>.json data/songs/<id>.json   # transcription → chart
python3 $S sync  data/songs/<id>.json                         # find the video offset, follow the record's tempo
python3 $S pages <id> page1.png page2.png                    # sheet images → data/sheets/<id>/page-N.png (for the editor)
python3 $S lines <id>                                         # check data/sheets/<id>/lines.json
python3 $S selftest
```

## Where files go

- Transcription: `data/sheets/<id>.json`. Song: `data/songs/<id>.json` (dev storage, git-ignored).
- Sheet for the editor: data/sheets/<id>/page-N.png and lines.json (protocol.md "Original sheet").
- If the user runs the installed app instead of a dev run, write to `~/Library/Application Support/DrumHero/songs/` (same for `sheets/`). Ask if unsure.
- Real songs are copyrighted: never put the sheet images, transcription or chart in the repo, `web/` or GitHub Pages.

## 1. Read the sheet

Full-page screenshots are too small to read note by note. Crop each system (line of staff) into halves and upscale 2×, then read the crops:

```bash
mkdir -p "$SCRATCH/crops"; ffprobe -v error -show_entries stream=width,height "$IMG"
ffmpeg -v error -y -i "$IMG" -vf "crop=1040:105:0:$Y,scale=2080:-1" "$SCRATCH/crops/r1_0.png"     # left half
ffmpeg -v error -y -i "$IMG" -vf "crop=1040:105:960:$Y,scale=2080:-1" "$SCRATCH/crops/r1_1.png"   # right half
```

Use the scratchpad for crops. Note the tempo (`♩ = 94`), time signature, section names and the last bar number.

Common drum notation (staff positions bottom → top):

| Symbol / position | Pad |
|---|---|
| Note head, bottom space | `kick` |
| Note head, 2nd space (just above kick) | `t3` (floor tom) |
| Note head, 3rd space (middle) | `snare` (ghost notes, rim, flams too: a flam is one hit) |
| Note heads, 4th space / top line | `t2`, `t1` |
| small `x` above the staff | `hh` (closed) |
| `⊗` (circled x), or `o` above an x | `hh`, open (`o`) |
| `x` below the staff | `hh`, foot (`p`) |
| bigger `X` on a ledger line above, often labelled C1/C2/C3 | `crash` |
| `x` on the top line, ride bell (◇) | `ride` |

Text like "tight hi hat" / "open hi hat" confirms the hi-hat reading. Stickings (L R), lyrics and dynamics don't matter. Articulations do: write them as letters in the row (next section).

## 2. Write the transcription

`data/sheets/<id>.json`:

```json
{
 "id": "back-in-black", "title": "Back In Black", "genre": "Rock", "bpm": 94,
 "youtube": "https://www.youtube.com/watch?v=pAgnJDJN4VA",
 "patterns": {
  "A":   {"hh": "xxxxxxxx", "kick": "x...x...", "snare": "..x...x."},
  "Acr": {"crash": "x.......", "hh": ".xxxxxxx", "kick": "x...x...", "snare": "..x...x."},
  "F":   {"hh": "x.x...x.x..x....", "kick": "x.....x.x..x....", "snare": "....x..x..x..xx."}
 },
 "bars": ["A*2", "Acr", "A*2", "F", {"crash": "x", "kick": "x"}]
}
```

- Each pad row is one bar split into equal steps: `x` = hit, `.` (or anything else) = rest. 8 chars = 8ths, 16 = 16ths, 12 = 8th triplets; rows of one bar may differ in length. Spaces and `|` are ignored (`"x... x... x... x..."`).
- A letter instead of `x` is a hit with an articulation (shown in the game, not judged): `o` open, `h` half-open, `p` foot (hh) · `g` ghost (note in brackets), `r` rim, `c` cross-stick, `f` flam (snare) · `b` bell (ride) · `k` choke (crash) · `a` accent (`>`, any pad). `build` stops on a letter the pad can't have.
- `bars`: one entry per bar, in order: a pattern name, `"name*N"` for N bars, or an inline bar. A bar in another meter: add `"_beats": 3`. `"beats"` at the top sets the default (4).
- Name a pattern for every repeated groove and write only the bars that differ. Build the list section by section and **check the bar count matches the sheet's last bar number** (`len(expand_bars)`); an off-by-one shifts everything after it.
- When a crash replaces the hi-hat on a beat, leave the hi-hat out there.
- Pads: `kick snare hh t1 t2 t3 crash ride` only. Times are computed later; never write ms by hand.

## 2b. Save the sheet for the editor

The editor shows the original sheet above the song, scrolled to the line with the bar being edited.

1. `python3 $S pages <id> <image>…` with the sheet images in page order.
2. Write `data/sheets/<id>/lines.json`: one entry per staff line, top to bottom, page by page, using the line boxes you cropped in step 1 (pixels of the original image, not of the 2× crop): `{"page": 1, "x": 0, "y": 412, "w": 1920, "h": 105, "firstBar": 17, "lastBar": 20}`. Bars are the sheet's own numbers (bar 1 = the sheet's first bar; the game's count-in bar has no number). Include the bar numbers printed above the line, the clef and a little margin in the box.
3. `python3 $S lines <id>`: fix anything it reports (a missing bar usually means a miscounted line).

## 3. Build and sync

`build` adds the empty count-in bar and writes the chart with `youtube.startMs: 0`.

`sync` downloads the audio once (cache: `~/Library/Caches/DrumHero/youtube/`), finds where the kicks/snares/crashes sound and rewrites the chart:
- `youtube.startMs`: chart ms where video 0:00 plays.
- Notes moved to where the record plays them: the record's overall tempo (also written to `bpm`) plus a slow per-6-second drift, for records without a click track.

Read its output:
- `record tempo X bpm (sheet Y)`: a few % apart is normal (sheets round the tempo). Far off (half/double) means the fit locked onto the wrong thing.
- `first note at N s in the video`: check it against the video (does the drumming start there?).
- `local drift` list: should change smoothly (e.g. `-10 +0 -30 -100 -150 -210 …`). Jumps back and forth by 100+ ms mean a weak lock: a bar-count mistake in the transcription is the usual cause; or the video is a live/different version from the sheet.
- `sync --no-warp` keeps only the global fit.

If `yt-dlp` fails with "Requested format is not available" or no formats, it is outdated: `brew upgrade yt-dlp`.

## 4. Hand over

Tell the user: bars and notes count, record tempo, where the drums start in the video, anything in the sheet that didn't match the record (e.g. the sheet's count-in bars), and that the game's Play pause sheet has "Drums start here" and −/+ to nudge the offset (stored in `song-offsets`, kept across re-imports). The Songs page lists the song after a refresh.
