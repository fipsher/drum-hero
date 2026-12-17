# Latency plan

Goal: the user never tunes the network. Wi-Fi delay is measured and removed by the app; the user sets the drum
latency (Calibration step 1) and, once per device, the screen delay (step 2).

## Where the delay comes from

```
stick → module → USB MIDI → Mac app ──Wi-Fi──→ phone → judge
                                                phone → speaker → ear      (audio out)
                                                phone → screen → eye       (screen)
```

| Part | Size | Varies? | Who handles it |
|------|------|---------|----------------|
| Drum: module + USB MIDI to the Mac callback | ~2–10 ms | constant per kit | **user**, one setting (Calibration step 1) |
| Network: Mac → phone over Wi-Fi | 5–50 ms | jittery, changes with the room | **auto**: clock sync, below |
| Audio out: phone → speaker/headphones | 5–200 ms (Bluetooth) | constant per output | **auto**: `AudioContext.getOutputTimestamp` already maps the song clock to what is audible |
| Screen: render → display | ~10–40 ms | constant per device | Calibration step 2, per device |

Before this plan, Calibration step 1 measured drum + network as one number, and the network part
kept moving (Wi-Fi jitter), so no single offset could ever be right.

## Network: measured automatically

1. **Ping/pong** (`protocol.md`): every 2 s the UI sends `ping`; the Mac answers `pong` with its clock
   (`t`, same `Stopwatch` clock as the hit stamps). The UI notes when it sent and received it.
2. **Clock sync** (`web/src/clocksync.ts`): from each round trip, `offset = t − (sent + received) / 2`.
   Keep the last 30 samples and trust the one with the smallest round trip (least queueing, NTP style).
   Error is at most half that round trip's asymmetry, typically 1–3 ms.
3. **Hits keep their Mac time.** A hit's phone time = its Mac stamp `t` − offset. The judge no longer sees
   when the message *arrived*, so Wi-Fi delay and jitter drop out entirely. Until the first pong the UI
   falls back to the arrival time.
   The hit still *arrives* late, so a note waits 100 ms past its window before it counts as missed
   (`lateGraceMs`), else a good hit on a slow hop would land on an already-expired note.
4. **Show it**: round trip and its jitter in the Play footer and on Setup. If it is high, the clock sync is
   less exact and hits arrive late on screen (feedback only, not the score).

Result: Calibration step 1 with the kit now measures drum latency only (plus the player's own habit),
and the number stays put between sessions.

## Phases

- [x] **1. Ping/pong + clock sync + RTT display.**
- [x] **2. Judge kit hits at their Mac time**, mapped to the phone clock, with a late-delivery grace.
      Tested in unit tests and on localhost only; not yet on real Wi-Fi with the iPhone and the kit.
- [ ] **3. Split the stored settings.** Drum latency belongs to the kit → store it on the Mac
      (`/api/docs/settings`); screen delay stays per device (localStorage). Today both live in
      the phone's localStorage as `dh.offsetMs` / `dh.visualMs`. Taps on the screen have their own
      touch latency, so they need their own offset when this split happens.
- [ ] **4. Auto-check drift.** Re-sync continuously (already the case), and warn on Setup if the
      offset jumps by more than a few ms (clock step, Mac sleep).
- [ ] **5. Judge on the Mac** (CLAUDE.md). With synced clocks the phone can tell the Mac when the song
      started in Mac time; the Mac then judges each hit in the MIDI callback with zero network in the
      path, and the phone only renders the result.
