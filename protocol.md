# Mac ↔ web protocol

The one place that defines the messages between the Mac app and the web UI. Both sides follow it.

## WebSocket `/ws`

JSON text frames, one message per frame.

### Mac → UI: `hit`

Sent the moment the kit sends a MIDI note-on (velocity > 0).

```json
{ "type": "hit", "note": 38, "pad": "snare", "velocity": 97, "t": 123456.78 }
```

| Field | Meaning |
|-------|---------|
| `note` | MIDI note number. |
| `pad` | `kick` `snare` `hh` `t1` `t2` `t3` `crash` `ride`, from the pad map in storage (`docs/padmap.json`); `null` for an unmapped note. |
| `velocity` | 1–127. Not judged yet. |
| `t` | Mac clock: ms since the Mac app started (monotonic `Stopwatch`), stamped first thing in the MIDI callback. |

The UI judges the hit at `t` mapped to its own clock (see ping/pong), so Wi-Fi delay doesn't count.

### UI → Mac: `ping`, Mac → that UI: `pong`

Clock sync and round-trip measurement (`docs/latency.md`). The UI pings every 2 s (and 5 times right after connecting).

```json
{ "type": "ping", "id": 42 }
{ "type": "pong", "id": 42, "t": 123456.78 }
```

`t` is the Mac clock when the ping arrived. Anything else the UI sends is ignored.

## HTTP `/api` (storage)

Plain JSON files in the data folder: `~/Library/Application Support/DrumHero/` (dev runs: `<repo>/data/`).
Off the hit path; the UI loads what it needs before play starts.

| Call | Does |
|------|------|
| `GET /api/docs/{name}` | The doc as JSON; 404 if it doesn't exist. `name`: `[a-z0-9-]{1,40}`. |
| `PUT /api/docs/{name}` | Replaces the doc (body: any JSON, ≤ 1 MB; 400 if not JSON). Written atomically. |
| `GET /api/songs` | Array of every `songs/*.json` that parses. The UI checks each chart's shape and skips bad ones. Before listing, the Mac app converts new or changed `songs/*.mid` (below). |
| `PUT /api/songs/{id}` | Saves an imported song as `songs/<id>.json`, replacing one with that id (body: the chart JSON, ≤ 4 MB; 400 if not JSON or `id` isn't `[A-Za-z0-9_-]{1,60}`). Written atomically. The UI checks the chart's shape before sending; the Songs page's Import button uses it. The previous file, if any, is kept as songs/<id>.json.bak (one backup). |
| `GET /api/songs/audio/{file}` | A song's audio file from `songs/`: a bare file name, `.mp3` `.m4a` `.wav` `.aac` only; 404 otherwise. Range requests work. |
| `GET /api/sheets/{id}/{file}` | A file of a song's original sheet from `sheets/<id>/`: `lines.json` or an image (`[A-Za-z0-9_-]{1,60}` + `.png` `.jpg` `.jpeg` `.webp`); 404 otherwise. |
| `PUT /api/sheets/{id}/{file}` | Saves an image there (body: the image bytes, ≤ 10 MB; 400 for a bad id or name, `lines.json` included; 413 over 10 MB). The editor's Add sheet image uses it. |

Docs in use:

| Doc | Shape | Written by |
|-----|-------|------------|
| `padmap` | `{ "36": "kick", "38": "snare", … }` MIDI note → pad. TD-1 defaults on first run; edit the file to remap. | Mac (default), user |
| `progress` | `{ "best": { "<chart id>": 0.85 }, "last": "<chart id>" }` best clean practice tempo (rate of the chart's BPM), last practised. | UI |
| `flags` | `{ "<chart id>": [17, 18] }` bars flagged as wrong in Play's pause sheet; the editor opens at the first and clears a bar's flag when that bar is saved changed (or with Unflag bar). | UI |
| `song-offsets` | `{ "<chart id>": 20 }` ms to move a song's audio against its notes (+ = music later), set in Play's pause sheet. Kept out of the song file so a re-import keeps it. | UI |

### Song file (`songs/<anything>.json`)

```json
{ "id": "my-song", "title": "My Song", "genre": "Rock", "bpm": 100,
  "notes": [ { "time": 2400, "pad": "kick" }, { "time": 3000, "pad": "snare" } ] }
```

`time` is ms from the song start. Leave the first bar empty: the count-in plays there.

Optional: `"audio": "My Song.m4a"` (a file in `songs/`) and `"audioStartMs": 2000`, the chart ms where the audio file's start plays. The UI fetches and decodes it before play starts and plays it on the song clock; tempo below 100% also lowers the pitch.

Optional: `"youtube": { "id": "<11-char video id>", "startMs": -4000 }`, a YouTube video as the music when there is no `audio`. `startMs` is the chart ms where the video's 0:00 plays (negative: the video starts before the chart, e.g. to skip an intro). The UI embeds it with the official IFrame Player API in a visible 200×200 player (YouTube's minimum; ads are not blocked), starts it from the Start tap (iOS), and steers it to the song clock: pause with the song, seek when it is off by more than 150 ms, `setPlaybackRate` for the tempo (YouTube keeps the pitch). If YouTube can't play a tempo, the video waits until the tempo is one it can. The `song-offsets` nudge applies to it too.

Optional per note: `"art"`, how it is played: `open` `half` `foot` `accent` (hi-hat); `ghost` `accent` `rim` `xstick` `flam` (snare); `bell` `accent` (ride); `choke` `accent` (crash); `accent` (kick, toms). Absent = a plain hit. Display only: hits are judged on pad and time. An articulation the pad can't have is ignored.

Optional: `"edited": true`, set when the song is saved from the editor. The MIDI import never rebuilds an edited song (delete the json to re-import).

### Original sheet (`sheets/<id>/`)

The drum sheet a song was transcribed from, shown above the song in the editor. Written by the drum-sheet skill (or the editor's Add sheet image), read by the editor. Copyrighted: stays in the data folder.

- `page-1.png`, `page-2.png`, …: the sheet pages.
- `lines.json` (optional): where each staff line is, so the editor shows the line with the bar being edited.

```json
[{ "page": 1, "x": 0, "y": 412, "w": 1920, "h": 105, "firstBar": 17, "lastBar": 20 }]
```

Pixels of that page image. Bars are the sheet's own numbers, which are the song's: bar 1 is the first bar after the count-in. Without `lines.json` the editor shows the pages and lets you pan freely.

(`sheets/<id>.json`, the skill's transcription, stays where it is; it is not served.)

### MIDI import (`songs/<name>.mid`)

Drop `<name>.mid` (and `<name>.mp3|m4a|wav|aac`, same name) into `songs/`, then refresh the page. The Mac app writes `<name>.json`:

- Notes from the General MIDI drum channel (10) only, mapped by the GM drum map (35/36 kick, 37–40 snare, 41/43 t3, 45/47 t2, 48/50 t1, 42/44/46 hh, 49/52/55/57 crash, 51/53/59 ride); other notes are dropped. One pad hit twice within 25 ms counts once.
- 46 → hi-hat `open`, 44 → hi-hat `foot`, 40 → snare `rim`, 53 → ride `bell` (`art`).
- Times follow the file's tempo map. `bpm` is the first tempo (the metronome and bar numbers assume it stays).
- If the first note is in bar 1, everything moves one bar later for the count-in, and `audioStartMs` moves the audio with it (the .mid and the audio are assumed to start together).
- `id` from the file name, `title` the file name, `genre` `"Imported"`. Edit `title` and `genre` in the json: a re-import keeps them. `midi` records which .mid it came from: the chart is rebuilt when the .mid or its audio file changes.
- A chart with `"edited": true` (saved from the editor) is never rebuilt, even when the .mid changes. Delete the json to re-import.
