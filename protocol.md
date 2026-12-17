# Mac ↔ web protocol

The one place that defines the messages between the Mac app and the web UI. Both sides follow it.

Transport: WebSocket at `/ws`, JSON text frames, one message per frame.

## Mac → UI

### `hit`

Sent the moment the kit sends a MIDI note-on (velocity > 0).

```json
{ "type": "hit", "note": 38, "velocity": 97, "t": 123456.78 }
```

| Field | Meaning |
|-------|---------|
| `note` | MIDI note number. The UI maps it to a pad (`web/src/chart.ts`, `NOTE_TO_PAD`). |
| `velocity` | 1–127. Not judged yet. |
| `t` | Ms since the Mac app started (monotonic `Stopwatch`), stamped in the MIDI callback. The UI does not use it yet. |

For now the UI judges a hit at the moment the message arrives. Judging on the Mac against its song clock comes later (see CLAUDE.md).

## UI → Mac

Nothing yet. The server reads and ignores incoming frames.
