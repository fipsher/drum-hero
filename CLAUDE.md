# Drum Hero

A personal rhythm-game trainer for learning drums: notes scroll down lanes (Guitar Hero style), I hit the real kit, the game judges timing. Single user, home use. Not a commercial product, not a clone of any existing game: original name, art and songs only.

## Parts

| Part | Runs on | Job |
|------|---------|-----|
| `web/` | Phone / tablet browser (Safari on iOS/iPadOS) | The game screen: renders highway, notes, results. |
| `mac/` | MacBook, USB to the kit | The brain: reads MIDI, judges hits, keeps score and song clock. |
| `server/` | Same Mac, local only | Relay + storage: pushes Mac app hit events to the web UI; stores songs, drum sheets and all configs. No game logic. |

Data flow when everything runs:

```
Roland TD-1KPX --USB MIDI--> Mac app --localhost--> backend --WebSocket (LAN)--> web UI on phone/tablet
                                                    |
                                                 storage (songs, drum sheets, configs)
```

## Hardware

- Kit: **Roland TD-1KPX**. USB-MIDI class compliant: shows up on macOS with no driver, CoreMIDI sees it.
- Expected MIDI notes (TD-1 defaults; **verify with a MIDI monitor before hard-coding**, the module lets you remap):
  kick 36, snare 38, snare rim 40, tom1 48, tom2 45, tom3 43, hi-hat closed 42 / open 46 / pedal 44 (edge: closed 22 / open 26, verified on the TD-1KPX), crash 49 (edge 55), ride 51 (edge 59, bell 53).
- Velocity matters (ghost notes vs accents) but v1 only judges timing and pad.
- Hi-hat openness also comes as CC 4; ignore until needed.

## Hard constraints (read before designing anything)

1. **iOS Safari has no Web MIDI.** The phone cannot read the drums directly. That is the whole reason the Mac app exists.
2. **HTTPS page cannot open `ws://` to the LAN** (mixed content). The GitHub Pages copy (`https://…github.io`) therefore cannot talk to the Mac. Plan: the Mac serves the same web build over plain `http://<mac>.local:<port>`; when connected, open the UI from there. The GitHub Pages copy is the standalone/offline mode.
3. **Latency and timing.** Wi-Fi adds jitter (often 5–50 ms). Judge hits against a clock that is calibrated per device: a manual audio/visual offset setting (like rhythm games' "calibration") is mandatory, not optional. Stamp MIDI events on the Mac when they arrive, send the timestamp with the hit.
4. **Everything local.** No cloud backend, no accounts, no analytics. Only the static UI may live on GitHub Pages.

## Modes

- **Connected:** UI served by the Mac, hits come from the kit via WebSocket.
- **Standalone (GitHub Pages):** no Mac, no backend, so no storage. Ships a few bundled demo songs in the static build. Must still load and play: browse songs, watch the highway, practise with on-screen taps or a keyboard, metronome. Never assume the backend exists; detect it and degrade.

## Decisions

- **Low latency is the top priority.** Every design choice is judged by the delay it adds between a stick hit and the result on screen.
- **The Mac app does the hard work:** MIDI input, timestamping, pad mapping, hit judging, scoring, song clock.
- **The Mac app registers every hit** and sends it to the UI through the backend; the UI never talks to the kit.
- **The backend is the relay and the single storage:** it passes messages between the Mac app and the iPhone UI, serves the web build, and stores songs, drum sheets and all configs (pad mapping, calibration offset, settings). Both the Mac app and the UI read/write storage through it. No game logic in it. It runs on the same laptop as the Mac app.
- Storage starts as plain files on disk (a data folder of JSON + audio). Add a database only if files stop being enough.
- **The iPhone UI mostly renders** what the Mac sends; it keeps its own render clock synced to the Mac's song clock.

### Latency rules

- WebSocket push, never polling. Send each hit the moment it arrives; no batching or throttling (TCP_NODELAY on).
- Small messages (compact JSON or binary), no per-hit HTTP requests.
- Storage is off the hot path: load the song/chart before play starts; never touch disk while forwarding a hit.
- Mac app → backend hop is in-process (see Tech stack): a hit goes from the MIDI callback straight to the WebSocket broadcast, no IPC.
- Phone on the same Wi-Fi as the Mac (5 GHz, ideally near the router); measure round-trip in the UI and show it.
- Network latency is measured and removed automatically (ping/pong clock sync, hits judged at their Mac timestamp); the user never tunes it. Plan and phases: `docs/latency.md`.

## Tech stack

**Mac side: all .NET (C#), .NET 10 LTS, developed in Rider.**
- MIDI: `Melanchall.DryWetMidi` (wraps CoreMIDI on macOS). Stamp each event with a monotonic clock (`Stopwatch.GetTimestamp()`) in the MIDI callback.
- Backend: ASP.NET Core (Kestrel) — WebSocket endpoint, static files for the web build, small REST API for storage. Storage = JSON/audio files in a data folder.
- The Mac app and the backend are **separate projects but run in one process**: the Mac app hosts the backend. Logic stays out of the backend project so it could be split into its own process later if ever needed.
- Mac app UI: **Avalonia, a normal Dock app whose window is the game**: a `NativeWebView` (system WebKit) shows the same web UI the phone opens, from the Mac's own server. A slim strip on top has kit and phone status, Songs folder and Phone link (URL, QR code, Copy address, Open in browser). No menu-bar icon (it gets lost among the others). Closing the window quits.
- Tests: xUnit.

**Web UI: TypeScript + Vite + Canvas, no framework.**
- The note highway is a `requestAnimationFrame` loop drawing to a `<canvas>`; menus are plain DOM.
- Native browser `WebSocket`; no client libraries for networking.
- Tests: Vitest for timing/sync code.
- Builds to static files: served by the backend (connected mode) and deployed to GitHub Pages (standalone mode).

**Local dev runs: Aspire.**
- `mac/DrumHero.AppHost` starts everything with one run (F5 in Rider or `aspire run`): the Mac app (which hosts the backend) and the Vite dev server for `web/`, plus the Aspire dashboard for logs and traces.
- `mac/DrumHero.ServiceDefaults` holds the standard Aspire wiring (OpenTelemetry, health checks); `DrumHero.Server` calls it.
- In dev, Vite proxies `/api` and `/ws` to the backend so the phone opens one URL.
- Aspire is **dev-only**. The shipped app never needs it, and it must not sit on the hit path.

### Layout

```
DrumHero.slnx
mac/DrumHero.AppHost/    # Aspire AppHost: dev orchestration only
mac/DrumHero.ServiceDefaults/  # Aspire shared defaults
mac/DrumHero.Mac/        # entry point: MIDI input, hit judging, scoring, song clock; status window; hosts the backend
mac/DrumHero.Server/     # ASP.NET Core: WebSocket relay, static files, storage API (no game logic)
mac/DrumHero.Tests/      # xUnit
web/                     # Vite + TS app
data/                    # dev storage, git-ignored (installed app uses ~/Library/Application Support/DrumHero/); format in protocol.md
docs/                    # plans (latency.md)
```

### Commands

```bash
cd mac/DrumHero.AppHost && dotnet run --launch-profile http   # everything: Mac app + Vite + Aspire dashboard
dotnet test DrumHero.slnx                                      # .NET tests
cd web && npm run dev                                          # web only (expects the Mac app on :5180)
cd web && npm run build                                        # static build → web/dist (the Mac app build copies it into wwwroot)
```

- Dev URLs: phone opens `http://<mac>.local:5173` (Vite, proxies `/ws` and `/api` to the Mac app). Without Aspire the Mac app listens on `http://0.0.0.0:5180`.
- Aspire is pinned to **13.6.x**: 17.x needs .NET 11. The `http` launch profile sets `ASPIRE_ALLOW_UNSECURED_TRANSPORT=true` (local only).
- Mac app gotchas: `Main` stays synchronous (Avalonia needs the macOS main thread); after the UI loop ends, stop the host via `Task.Run` or it deadlocks on Avalonia's sync context; SIGTERM closes the UI through `ApplicationStopping`.

## Local deployment

Goal: one Mac app. Starting it starts the backend; quitting it stops the backend.

- Because the backend runs **inside the Mac app's process**, this comes for free: Kestrel starts with the app and dies with it. No launchd agent, no separate service, nothing left running.
- Quit = the window's Quit button or closing the window → stop MIDI, stop the ASP.NET Core host (graceful), exit. Also handle Cmd-Q / logout the same way.
- Package: `dotnet publish -r osx-arm64 --self-contained` wrapped in a `DrumHero.app` bundle (Info.plist + icon). The `web/` production build is copied into the bundle and served by Kestrel. Ad-hoc code signing is enough for personal use; no notarization.
- `NSAppSleepDisabled = true` in Info.plist so App Nap never throttles MIDI handling. No `LSUIElement`: it is a Dock app.
- Storage lives outside the bundle in `~/Library/Application Support/DrumHero/` so reinstalling the app never wipes songs or configs.
- Kestrel listens on the LAN (e.g. `http://0.0.0.0:5180`); macOS asks once to allow incoming connections. The status window shows the `http://<mac>.local:5180` URL and its QR code.
- A VPN client (e.g. FortiClient) can block the phone's incoming connection even with the macOS firewall off; then use Open in browser on the Mac.
- Optional later: "Open at login" toggle. Not in v1.

## Drum sounds

- Every kit hit plays a synthesized drum from the screen device (`web/src/drums.ts`): its own AudioContext, because the song's context is suspended on pause. Presets (8 synth + 8 recorded kits in `web/public/kits/`), on/off and volume are per device, in Setup. Recorded kits: sources, licenses and rebuild steps in docs/drum-kits.md (scripts in `tools/kits/`); only CC0 / public-domain / CC-BY samples go in the repo. Spec: docs/superpowers/specs/2026-12-18-drum-sounds-design.md.

## Songs

- Chart format: JSON (`bpm`, `notes: [{time, pad}]`, optional `audio` + `audioStartMs`); spec in `protocol.md`.
- Bundled songs (standalone too) are original practice songs written for this app, rated 1–5 stars from the chart (`web/src/difficulty.ts`).
- Real songs: my own MIDI drum files and audio I own, dropped into the storage `songs/` folder; the Mac app converts the .mid. They stay on the Mac: no copyrighted audio or charts in the repo or on GitHub Pages.
- Fix a song in the editor (Sheet view, iPad/laptop): Songs → Edit, or Edit here in Play's pause sheet; the phone flags bars; the original sheet shows above (drum-sheet skill saves it, or Add sheet image); Record bar records from the kit. Spec: docs/superpowers/specs/2026-12-18-song-editor-design.md.

## Conventions

- Keep it small: this is a hobby tool for one drummer. No feature, option or abstraction nobody asked for.
- Shared message shape between Mac and web lives in one place (e.g. `protocol.md` or a shared schema) and both sides follow it.
- Timing code (judging windows, offset calibration, clock sync) gets unit tests; it is the core of the game.
- Pad mapping (MIDI note → lane) is data in backend storage, editable without code changes, because the module can be remapped.
