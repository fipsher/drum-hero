# Song editor, step 1: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Edit a song in the Sheet view on iPad or laptop (add, remove, re-pad notes, set articulations), play or loop it to check, save it back to the Mac with a backup, and flag bars from the phone.

**Architecture:** Pure editing logic (`web/src/edit.ts`: slot hit-testing, note ops, undo history) is unit-tested; `SheetView` gains an edit mode (all bars, geometry, hover mark, selection) and draws articulations; a new `editor` screen wires it together. Articulations are an optional `art` on a note, drawn by all three views, never judged. Backend keeps one `.bak` per song on save; the `.mid` import skips songs marked `edited`.

**Tech Stack:** TypeScript + Vite + VexFlow 5 + Vitest (web), .NET 10 ASP.NET Core + DryWetMidi + xUnit (Mac).

Spec: `docs/superpowers/specs/2026-12-18-song-editor-design.md`. This plan is its "Build order" step 1. Not in this plan: the original sheet strip, sheet endpoints, Record bar, drum-sheet skill changes (step 2).

## Global Constraints

- Low latency first: nothing here touches the hit path (MIDI callback → WebSocket). Storage is read before play, written on Save only.
- Articulations are **display only**: `Judge` ignores `art`.
- `art` values: `open` `half` `foot` `accent` `ghost` `rim` `xstick` `flam` `bell` `choke`; allowed per pad: hh: open, half, foot, accent · snare: ghost, accent, rim, xstick, flam · ride: bell, accent · crash: choke, accent · kick, t1, t2, t3: accent. Anything else is dropped on load.
- Editor needs: the backend (`hasBackend()`), a screen ≥ 700 px wide, and a non-built-in song (built-ins live in code, not storage).
- Backup file name: `songs/<id>.json.bak` (never `*.json`: the song list reads every `songs/*.json`).
- No new dependencies. No frameworks. Keep it small (CLAUDE.md).
- Every user-visible string: sentence case, no "please", no "!".
- Commit after each task; messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

Commands: web tests `cd web && npx vitest run`, web types+build `cd web && npm run build`, .NET tests `dotnet test DrumHero.slnx`.

---

### Task 1: `art` and `edited` in the song format

**Files:**
- Modify: `web/src/chart.ts` (types near the top; `parseChart` at the bottom)
- Create: `web/src/art.test.ts`
- Modify: `protocol.md` (section "Song file")

**Interfaces:**
- Produces: `type Art`, `ARTS: Record<Pad, Art[]>`, `Note.art?: Art`, `Chart.edited?: boolean`, `noteLook(art?: Art): { scale: number; alpha: number; hollow: boolean }`. `parseChart` keeps valid `art` and `edited: true`.

- [ ] **Step 1: Write the failing tests** (`web/src/art.test.ts`)

```ts
import { describe, expect, it } from 'vitest'
import { noteLook, parseChart } from './chart'

const song = (notes: unknown[], extra = {}) => ({ id: 's', title: 'S', genre: 'x', bpm: 100, notes, ...extra })

describe('articulations in song files', () => {
  it('keeps an articulation the pad can have', () => {
    const c = parseChart(song([{ time: 2400, pad: 'hh', art: 'open' }, { time: 2600, pad: 'snare', art: 'ghost' }]))!
    expect(c.notes).toEqual([{ time: 2400, pad: 'hh', art: 'open' }, { time: 2600, pad: 'snare', art: 'ghost' }])
  })

  it('drops an unknown articulation or one the pad cannot have, keeping the note', () => {
    const c = parseChart(song([{ time: 2400, pad: 'kick', art: 'open' }, { time: 2600, pad: 'hh', art: 'wobble' }]))!
    expect(c.notes).toEqual([{ time: 2400, pad: 'kick' }, { time: 2600, pad: 'hh' }])
  })

  it('keeps edited only when true', () => {
    expect(parseChart(song([{ time: 2400, pad: 'kick' }], { edited: true }))!.edited).toBe(true)
    expect(parseChart(song([{ time: 2400, pad: 'kick' }], { edited: 'yes' }))!.edited).toBeUndefined()
  })
})

describe('noteLook', () => {
  it('draws accents bigger, ghosts smaller and dimmer, open hats hollow', () => {
    expect(noteLook()).toEqual({ scale: 1, alpha: 1, hollow: false })
    expect(noteLook('accent').scale).toBeGreaterThan(1)
    expect(noteLook('ghost')).toEqual({ scale: 0.7, alpha: 0.55, hollow: false })
    expect(noteLook('open').hollow).toBe(true)
    expect(noteLook('bell')).toEqual({ scale: 1, alpha: 1, hollow: false })
  })
})
```

- [ ] **Step 2: Run to see them fail**

Run: `cd web && npx vitest run src/art.test.ts`
Expected: FAIL (`noteLook` is not exported; `art` is dropped).

- [ ] **Step 3: Implement** in `web/src/chart.ts`

Replace the `Note` type and add `Art`/`ARTS` right after `Pad`:

```ts
/** How a note is played. Display only: judging looks at pad and time. */
export type Art = 'open' | 'half' | 'foot' | 'accent' | 'ghost' | 'rim' | 'xstick' | 'flam' | 'bell' | 'choke'

/** Articulations each pad can have; no `art` = a plain hit. */
export const ARTS: Record<Pad, Art[]> = {
  hh: ['open', 'half', 'foot', 'accent'],
  snare: ['ghost', 'accent', 'rim', 'xstick', 'flam'],
  ride: ['bell', 'accent'],
  crash: ['choke', 'accent'],
  kick: ['accent'], t1: ['accent'], t2: ['accent'], t3: ['accent'],
}

/** One note: `time` in ms from song start. */
export type Note = { time: number; pad: Pad; art?: Art }
```

In `Chart` add after `youtube`:

```ts
  edited?: boolean // saved from the editor: the .mid import leaves it alone
```

Add after `PAD_COLOR`:

```ts
/** How the highway and tabs hint an articulation: accents bigger, ghosts smaller and dimmer, open hi-hat hollow. */
export function noteLook(art?: Art) {
  return { scale: art === 'accent' ? 1.3 : art === 'ghost' ? 0.7 : 1, alpha: art === 'ghost' ? 0.55 : 1, hollow: art === 'open' }
}
```

In `parseChart`, replace the `notes:` line of the returned object and add `edited` after the `youtube` spread:

```ts
    notes: c.notes!
      .map((n) => ({ time: n.time, pad: n.pad, ...(ARTS[n.pad].includes(n.art as Art) ? { art: n.art } : {}) }))
      .sort((a, b) => a.time - b.time),
```

```ts
    ...(c.edited === true ? { edited: true } : {}),
```

- [ ] **Step 4: Run all web tests**

Run: `cd web && npx vitest run`
Expected: all PASS (existing `songs.test.ts` still passes: notes without `art` come out unchanged).

- [ ] **Step 5: Document** in `protocol.md`, section "Song file", after the YouTube paragraph:

```markdown
Optional per note: `"art"`, how it is played: `open` `half` `foot` `accent` (hi-hat); `ghost` `accent` `rim` `xstick` `flam` (snare); `bell` `accent` (ride); `choke` `accent` (crash); `accent` (kick, toms). Absent = a plain hit. Display only: hits are judged on pad and time. An articulation the pad can't have is ignored.

Optional: `"edited": true`, set when the song is saved from the editor. The MIDI import never rebuilds an edited song (delete the json to re-import).
```

- [ ] **Step 6: Commit**

```bash
git add web/src/chart.ts web/src/art.test.ts protocol.md
git commit -m "Song format: optional note articulation and edited flag"
```

---

### Task 2: Backend keeps the previous song version

**Files:**
- Modify: `mac/DrumHero.Server/Store.cs` (`WriteSong`)
- Test: `mac/DrumHero.Tests/ApiTests.cs`
- Modify: `protocol.md` (`PUT /api/songs/{id}` row)

**Interfaces:**
- Produces: `PUT /api/songs/{id}` copies an existing `songs/<id>.json` to `songs/<id>.json.bak` before replacing it.

- [ ] **Step 1: Write the failing test** (add to `ApiTests`)

```csharp
    [Fact]
    public async Task Saving_a_song_keeps_the_previous_version_as_bak()
    {
        var first = """{"id":"s","title":"S","genre":"x","bpm":100,"notes":[{"time":2400,"pad":"kick"}]}""";
        var second = first.Replace("kick", "snare");
        Assert.Equal(HttpStatusCode.NoContent, (await _http.PutAsync("/api/songs/s", new StringContent(first))).StatusCode);
        Assert.False(File.Exists(Path.Combine(_data, "songs", "s.json.bak")));

        Assert.Equal(HttpStatusCode.NoContent, (await _http.PutAsync("/api/songs/s", new StringContent(second))).StatusCode);
        Assert.Equal(first, File.ReadAllText(Path.Combine(_data, "songs", "s.json.bak")));
        Assert.Equal(second, File.ReadAllText(Path.Combine(_data, "songs", "s.json")));
        Assert.Equal(1, JsonDocument.Parse(await _http.GetStringAsync("/api/songs")).RootElement.GetArrayLength()); // the backup is no song
    }
```

- [ ] **Step 2: Run to see it fail**

Run: `dotnet test DrumHero.slnx --filter Saving_a_song_keeps_the_previous_version_as_bak`
Expected: FAIL (no `.bak` file).

- [ ] **Step 3: Implement** in `Store.WriteSong`, inside `lock (_write)` before `var tmp = ...`:

```csharp
            if (File.Exists(path)) File.Copy(path, path + ".bak", overwrite: true); // one undo for a bad save
```

Update its doc comment: `/// Saves a song as songs/<id>.json (replacing one with that id, whose old file becomes <id>.json.bak), atomically, after checking it is JSON.`

- [ ] **Step 4: Run all .NET tests**

Run: `dotnet test DrumHero.slnx`
Expected: all PASS.

- [ ] **Step 5: Document** — in `protocol.md` append to the `PUT /api/songs/{id}` row: ` The previous file, if any, is kept as songs/<id>.json.bak (one backup).`

- [ ] **Step 6: Commit**

```bash
git add mac/DrumHero.Server/Store.cs mac/DrumHero.Tests/ApiTests.cs protocol.md
git commit -m "Keep the previous version of a song as .json.bak on save"
```

---

### Task 3: MIDI import keeps articulations and skips edited songs

**Files:**
- Modify: `mac/DrumHero.Mac/SongImport.cs`
- Test: `mac/DrumHero.Tests/SongImportTests.cs`
- Modify: `protocol.md` (section "MIDI import")

**Interfaces:**
- Produces: `SongImport.Result.Notes` is `List<(int Time, string Pad, string? Art)>`; chart notes get `"art"` for GM 46 (open), 44 (foot), 40 (rim), 53 (bell). `Run` never rewrites a chart with `"edited": true`.

- [ ] **Step 1: Write the failing tests**

In `Converts_the_drum_channel_following_tempo_changes`, replace the `Assert.Equal(new[] {...}, ...)` with:

```csharp
        Assert.Equal(
            new (int, string, string?)[] { (2000, "hh", null), (2000, "kick", null), (2500, "snare", null), (4000, "kick", null) },
            r.Notes.OrderBy(n => n.Time).ThenBy(n => n.Pad)); // 42 comes before 46 at 0: the closed hat is the one kept
```

Add:

```csharp
    [Fact]
    public void Keeps_the_articulations_the_file_spells_out()
    {
        var r = SongImport.Convert(File([
            (0, new SetTempoEvent(500_000)),
            ..Hit(0, 46), ..Hit(480, 44), ..Hit(960, 40), ..Hit(1440, 53), ..Hit(1920, 38),
        ]));
        Assert.Equal(
            new (int, string, string?)[] { (2000, "hh", "open"), (2500, "hh", "foot"), (3000, "snare", "rim"), (3500, "ride", "bell"), (4000, "snare", null) },
            r.Notes);
    }

    [Fact]
    public void Leaves_a_song_edited_in_the_app_alone_when_its_mid_changes()
    {
        var dir = Directory.CreateTempSubdirectory().FullName;
        try
        {
            var mid = Path.Combine(dir, "a.mid");
            Song().Write(mid);
            SongImport.Run(dir, NullLogger.Instance);
            var path = Path.Combine(dir, "a.json");
            var chart = JsonNode.Parse(System.IO.File.ReadAllText(path))!.AsObject();
            chart["edited"] = true;
            chart["notes"] = new JsonArray(new JsonObject { ["time"] = 4000, ["pad"] = "t1" });
            System.IO.File.WriteAllText(path, chart.ToJsonString());

            File([(0, new SetTempoEvent(500_000)), ..Hit(0, 38), ..Hit(960, 38)]).Write(mid, overwriteFile: true);
            SongImport.Run(dir, NullLogger.Instance);

            var notes = JsonNode.Parse(System.IO.File.ReadAllText(path))!["notes"]!.AsArray();
            Assert.Equal("t1", (string?)Assert.Single(notes)!["pad"]);
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }
```

- [ ] **Step 2: Run to see them fail**

Run: `dotnet test DrumHero.slnx --filter SongImportTests`
Expected: compile error (tuple arity) — counts as failing.

- [ ] **Step 3: Implement** in `SongImport.cs`

After `Gm` add:

```csharp
    /// GM notes that say how a pad is played (chart `art`). Display only.
    static readonly Dictionary<int, string> GmArt = new() { [46] = "open", [44] = "foot", [40] = "rim", [53] = "bell" };
```

Change the record and the list:

```csharp
    public record Result(double Bpm, int ShiftMs, List<(int Time, string Pad, string? Art)> Notes, int Unknown);
```

```csharp
        var notes = new List<(int Time, string Pad, string? Art)>();
```

```csharp
            notes.Add(((int)Math.Round(ms), pad, GmArt.GetValueOrDefault(n.NoteNumber)));
```

```csharp
        return new Result(bpm, shift, notes.Select(n => (n.Time + shift, n.Pad, n.Art)).ToList(), unknown);
```

In `Import`, right after the up-to-date `return`:

```csharp
        if ((bool?)old?["edited"] == true)
        {
            log.LogInformation("{File} changed, but {Chart} was edited in the app: not rebuilt. Delete it to re-import.", Path.GetFileName(mid), Path.GetFileName(chartPath));
            return;
        }
```

Replace the `["notes"]` line:

```csharp
            ["notes"] = new JsonArray(r.Notes.Select(n =>
            {
                var note = new JsonObject { ["time"] = n.Time, ["pad"] = n.Pad };
                if (n.Art is not null) note["art"] = n.Art;
                return (JsonNode)note;
            }).ToArray()),
```

- [ ] **Step 4: Run all .NET tests**

Run: `dotnet test DrumHero.slnx`
Expected: all PASS.

- [ ] **Step 5: Document** — in `protocol.md` "MIDI import", add bullets:

```markdown
- 46 → hi-hat `open`, 44 → hi-hat `foot`, 40 → snare `rim`, 53 → ride `bell` (`art`).
- A chart with `"edited": true` (saved from the editor) is never rebuilt, even when the .mid changes. Delete the json to re-import.
```

- [ ] **Step 6: Commit**

```bash
git add mac/DrumHero.Mac/SongImport.cs mac/DrumHero.Tests/SongImportTests.cs protocol.md
git commit -m "MIDI import: articulations from GM notes; never rebuild an edited song"
```

---

### Task 4: Pure editing logic (`edit.ts`)

**Files:**
- Create: `web/src/edit.ts`
- Create: `web/src/edit.test.ts`

**Interfaces:**
- Consumes: `ARTS`, `Art`, `Chart`, `Note`, `Pad`, `barAt` from `chart.ts`.
- Produces:
  - `type Grid = 2 | 3 | 4` (steps per beat: eighths, triplets, sixteenths)
  - `PAD_LINE: Record<Pad, number>` (staff spaces below the top line)
  - `padAtLine(line: number): Pad | undefined`
  - `type BarBox = { number: number; start: number; top: number; spacing: number; xs: number[] }` (`xs`: x of beats 1–4, then the bar end; `top`: y of the top staff line)
  - `type Slot = { time: number; pad: Pad; x: number; y: number }`
  - `slotAt(boxes: BarBox[], x: number, y: number, beat: number, grid: Grid): Slot | undefined`
  - `noteAt(c: Chart, time: number, pad: Pad, tol: number): Note | undefined`
  - `addNote(c, time, pad, art?) / removeNote(c, time, pad) / movePad(c, time, pad, to) / setArt(c, time, pad, art | undefined): Chart`
  - `changedBars(a: Chart, b: Chart): number[]`
  - `class History { now; edits; dirty; push(c); undo(): boolean; redo(): boolean; markSaved() }`

- [ ] **Step 1: Write the failing tests** (`web/src/edit.test.ts`)

```ts
import { describe, expect, it } from 'vitest'
import { build, type Chart } from './chart'
import { History, addNote, changedBars, movePad, noteAt, padAtLine, removeNote, setArt, slotAt, type BarBox } from './edit'

// 120 BPM: beat 500 ms, bar 2000 ms; bar 1 starts at 2000 (one lead-in bar).
const chart = (): Chart => build('t', 'T', 'x', 120, [{ kick: 'x...', snare: '..x.' }, {}])
const box: BarBox = { number: 1, start: 2000, top: 100, spacing: 10, xs: [50, 100, 150, 200, 250] }

describe('padAtLine', () => {
  it('reads the drum key', () => {
    expect(padAtLine(3.5)).toBe('kick')
    expect(padAtLine(1.5)).toBe('snare')
    expect(padAtLine(2.4)).toBe('t3')
    expect(padAtLine(-0.5)).toBe('hh')
    expect(padAtLine(-1)).toBe('crash')
    expect(padAtLine(5)).toBeUndefined()
    expect(padAtLine(-2)).toBeUndefined()
  })
})

describe('slotAt', () => {
  it('snaps a point to the grid and the pad row', () => {
    expect(slotAt([box], 75, 115, 500, 4)).toEqual({ time: 2250, pad: 'snare', x: 75, y: 115 })
    expect(slotAt([box], 99, 95, 500, 4)).toEqual({ time: 2500, pad: 'hh', x: 100, y: 95 }) // rounds up to beat 2
    expect(slotAt([box], 170, 135, 500, 3)).toEqual({ time: 3167, pad: 'kick', x: 150 + 50 / 3, y: 135 })
    expect(slotAt([box], 120, 115, 500, 2)).toEqual({ time: 2750, pad: 'snare', x: 125, y: 115 }) // the 'and' of beat 2
  })

  it('is nothing outside the staves', () => {
    expect(slotAt([box], 300, 115, 500, 4)).toBeUndefined()
    expect(slotAt([box], 75, 400, 500, 4)).toBeUndefined()
  })
})

describe('note edits', () => {
  it('adds in time order without duplicates, removes, finds near', () => {
    let c = addNote(chart(), 2500, 'hh', 'open')
    expect(c.notes.map((n) => `${n.time}${n.pad}${n.art ?? ''}`)).toEqual(['2000kick', '2500hhopen', '3000snare'])
    c = addNote(c, 2500, 'hh')
    expect(c.notes.filter((n) => n.pad === 'hh')).toEqual([{ time: 2500, pad: 'hh' }])
    expect(noteAt(c, 2520, 'hh', 62)).toEqual({ time: 2500, pad: 'hh' })
    expect(noteAt(c, 2600, 'hh', 62)).toBeUndefined()
    expect(removeNote(c, 2500, 'hh').notes).toHaveLength(2)
  })

  it('drops an articulation the pad cannot have', () => {
    expect(addNote(chart(), 2500, 'kick', 'open').notes[1]).toEqual({ time: 2500, pad: 'kick' })
    const c = setArt(chart(), 3000, 'snare', 'ghost')
    expect(c.notes[1]).toEqual({ time: 3000, pad: 'snare', art: 'ghost' })
    expect(setArt(c, 3000, 'snare', undefined).notes[1]).toEqual({ time: 3000, pad: 'snare' })
    expect(movePad(c, 3000, 'snare', 't1').notes[1]).toEqual({ time: 3000, pad: 't1' })
  })

  it('leaves the chart it was given alone', () => {
    const c = chart()
    addNote(c, 2500, 'hh')
    expect(c.notes).toHaveLength(2)
  })

  it('lists the bars that differ', () => {
    const a = chart()
    expect(changedBars(a, a)).toEqual([])
    expect(changedBars(a, setArt(addNote(a, 4500, 'hh'), 2000, 'kick', 'accent'))).toEqual([1, 2])
  })
})

describe('History', () => {
  it('undoes, redoes and knows unsaved work', () => {
    const a = chart()
    const h = new History(a)
    expect(h.dirty).toBe(false)
    const b = addNote(a, 2500, 'hh')
    h.push(b)
    expect([h.now, h.edits, h.dirty]).toEqual([b, 1, true])
    expect(h.undo()).toBe(true)
    expect([h.now, h.dirty]).toEqual([a, false])
    expect(h.undo()).toBe(false)
    expect(h.redo()).toBe(true)
    expect(h.now).toBe(b)
    h.markSaved()
    expect(h.dirty).toBe(false)
    h.push(removeNote(b, 2500, 'hh'))
    expect(h.redo()).toBe(false) // a new edit drops the redo list
  })
})
```

- [ ] **Step 2: Run to see them fail**

Run: `cd web && npx vitest run src/edit.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement** `web/src/edit.ts`

```ts
// Editing a chart (pure, no DOM): where a click on the staff lands, note edits, undo. Used by the editor screen.

import { ARTS, barAt, type Art, type Chart, type Note, type Pad } from './chart'

/** Steps per beat: 2 eighths, 3 eighth triplets, 4 sixteenths. */
export type Grid = 2 | 3 | 4

/** Where each pad sits on the staff, in staff spaces below the top line (the Sheet view's drum key). */
export const PAD_LINE: Record<Pad, number> = { crash: -1, hh: -0.5, ride: 0, t1: 0.5, t2: 1, snare: 1.5, t3: 2.5, kick: 3.5 }

/** The pad nearest a staff position; nothing far above or below the staff. */
export function padAtLine(line: number): Pad | undefined {
  if (line < -1.75 || line > 4.25) return undefined
  let best: Pad | undefined
  let d = Infinity
  for (const [p, l] of Object.entries(PAD_LINE) as [Pad, number][])
    if (Math.abs(l - line) < d) (d = Math.abs(l - line)), (best = p)
  return best
}

/** A drawn bar: `xs` = x of beats 1–4 then the bar end, `top` = y of the top staff line. */
export type BarBox = { number: number; start: number; top: number; spacing: number; xs: number[] }
export type Slot = { time: number; pad: Pad; x: number; y: number }

/** The grid slot and pad under a point on the sheet, with where to draw it; `beat` in ms. */
export function slotAt(boxes: BarBox[], x: number, y: number, beat: number, grid: Grid): Slot | undefined {
  const box = boxes.find(
    (b) => x >= b.xs[0] - b.spacing && x < b.xs[4] && y >= b.top - 2.5 * b.spacing && y <= b.top + 6 * b.spacing,
  )
  if (!box) return undefined
  const pad = padAtLine((y - box.top) / box.spacing)
  if (!pad) return undefined
  let b = 0
  while (b < 3 && x >= box.xs[b + 1]) b++
  const w = box.xs[b + 1] - box.xs[b]
  const step = Math.max(0, Math.round(((x - box.xs[b]) / w) * grid))
  return {
    time: Math.round(box.start + (b + step / grid) * beat),
    pad,
    x: box.xs[b] + (w * step) / grid,
    y: box.top + PAD_LINE[pad] * box.spacing,
  }
}

const same = (n: Note, time: number, pad: Pad) => n.time === time && n.pad === pad
const note = (time: number, pad: Pad, art?: Art): Note => (art && ARTS[pad].includes(art) ? { time, pad, art } : { time, pad })

/** A note on `pad` within `tol` ms of `time`. */
export const noteAt = (c: Chart, time: number, pad: Pad, tol: number) =>
  c.notes.find((n) => n.pad === pad && Math.abs(n.time - time) <= tol)

export function addNote(c: Chart, time: number, pad: Pad, art?: Art): Chart {
  const notes = [...c.notes.filter((n) => !same(n, time, pad)), note(time, pad, art)]
  return { ...c, notes: notes.sort((a, b) => a.time - b.time) }
}

export const removeNote = (c: Chart, time: number, pad: Pad): Chart => ({ ...c, notes: c.notes.filter((n) => !same(n, time, pad)) })

/** Same time, another pad; the articulation stays if the new pad can have it. */
export function movePad(c: Chart, time: number, pad: Pad, to: Pad): Chart {
  const n = c.notes.find((x) => same(x, time, pad))
  return !n || to === pad ? c : addNote(removeNote(c, time, pad), time, to, n.art)
}

export const setArt = (c: Chart, time: number, pad: Pad, art: Art | undefined): Chart => ({
  ...c,
  notes: c.notes.map((n) => (same(n, time, pad) ? note(time, pad, art) : n)),
})

/** Bar numbers (barAt) where the two charts' notes differ. */
export function changedBars(a: Chart, b: Chart): number[] {
  const key = (n: Note) => `${n.time}|${n.pad}|${n.art ?? ''}`
  const ka = new Set(a.notes.map(key))
  const kb = new Set(b.notes.map(key))
  const bars = new Set<number>()
  for (const n of a.notes) if (!kb.has(key(n))) bars.add(barAt(a, n.time))
  for (const n of b.notes) if (!ka.has(key(n))) bars.add(barAt(b, n.time))
  return [...bars].sort((x, y) => x - y)
}

/** Every edit since the editor opened, for undo and redo; knows whether `now` is what was last saved. */
export class History {
  private past: Chart[] = []
  private future: Chart[] = []
  private saved: Chart

  constructor(public now: Chart) {
    this.saved = now
  }

  get edits() {
    return this.past.length
  }

  get dirty() {
    return this.now !== this.saved
  }

  push(c: Chart) {
    if (c === this.now) return
    this.past.push(this.now)
    this.now = c
    this.future = []
  }

  undo() {
    const c = this.past.pop()
    if (c) this.future.push(this.now), (this.now = c)
    return !!c
  }

  redo() {
    const c = this.future.pop()
    if (c) this.past.push(this.now), (this.now = c)
    return !!c
  }

  markSaved() {
    this.saved = this.now
  }
}
```

- [ ] **Step 4: Run the tests**

Run: `cd web && npx vitest run src/edit.test.ts`
Expected: PASS. (If the triplet case is off by one ms, check the rounding: 2000 + (2 + 1/3) × 500 = 3166.67 → 3167.)

- [ ] **Step 5: Commit**

```bash
git add web/src/edit.ts web/src/edit.test.ts
git commit -m "Pure song editing: staff hit-testing, note edits, undo history"
```

---

### Task 5: Notation carries articulations

**Files:**
- Modify: `web/src/notation.ts`
- Test: `web/src/notation.test.ts`

**Interfaces:**
- Consumes: `Art`, `Pad` from `chart.ts`.
- Produces:
  - `Hit = { pad: Pad; time: number; art?: Art }` (from `notate`)
  - foot hi-hat goes in the feet voice with the kick
  - `KEY: Record<Pad, string>` (moved here from `sheet.ts`)
  - `type Written = { key: string; artic?: string; text?: string; ghost?: boolean; flam?: boolean }`
  - `writtenNote(pad: Pad, art?: Art): Written`
  - `keyLine(key: string): number` (higher = higher on the staff)

- [ ] **Step 1: Write the failing tests** (append to `web/src/notation.test.ts`; add `keyLine, writtenNote` to the `./notation` import)

```ts
describe('articulations', () => {
  it('keeps them on the written hits and puts the foot hi-hat with the kick', () => {
    const chart: Chart = { id: 'a', title: 'A', genre: 'x', bpm: 120, notes: [
      { time: 2000, pad: 'hh', art: 'open' }, { time: 2000, pad: 'kick' }, { time: 2500, pad: 'hh', art: 'foot' },
    ] }
    const [bar] = notate(chart, 1, 1)
    expect(bar.beats[0].hands[0].hits).toEqual([{ pad: 'hh', time: 2000, art: 'open' }])
    expect(bar.beats[1].feet[0].hits).toEqual([{ pad: 'hh', time: 2500, art: 'foot' }])
  })

  it('writes each articulation the usual way', () => {
    expect(writtenNote('snare')).toEqual({ key: 'c/5' })
    expect(writtenNote('hh', 'open')).toEqual({ key: 'g/5/x2', artic: 'ah' })
    expect(writtenNote('hh', 'foot')).toEqual({ key: 'd/4/x2' })
    expect(writtenNote('snare', 'ghost')).toEqual({ key: 'c/5', ghost: true })
    expect(writtenNote('snare', 'xstick')).toEqual({ key: 'c/5/cx' })
    expect(writtenNote('ride', 'bell')).toEqual({ key: 'f/5/d2' })
    expect(writtenNote('t1', 'accent')).toEqual({ key: 'e/5', artic: 'a>' })
  })

  it('orders keys bottom to top', () => {
    expect(['g/5/x2', 'd/4/x2', 'c/5', 'f/4'].sort((a, b) => keyLine(a) - keyLine(b))).toEqual(['d/4/x2', 'f/4', 'c/5', 'g/5/x2'])
  })
})
```

- [ ] **Step 2: Run to see them fail**

Run: `cd web && npx vitest run src/notation.test.ts`
Expected: FAIL (`writtenNote` not exported; `art` missing from hits).

- [ ] **Step 3: Implement** in `web/src/notation.ts`

Change the import to `import { LEAD_IN_BARS, barMsOf, beatMs, type Art, type Chart, type Pad } from './chart'` and `Hit` to:

```ts
export type Hit = { pad: Pad; time: number; art?: Art }
```

In `notate`, replace the `push` line:

```ts
    if (!at.some((h) => h.pad === n.pad)) at.push({ pad: n.pad, time: n.time, ...(n.art ? { art: n.art } : {}) })
```

Replace the `hands:`/`feet:` lines of `beats.push`:

```ts
      hands: events(slots.map((s) => s.filter((h) => !isFoot(h))), grid),
      feet: events(slots.map((s) => s.filter(isFoot)), grid),
```

Add above `notate`:

```ts
/** Played with a foot: written below, stems down. */
const isFoot = (h: Hit) => h.pad === 'kick' || h.art === 'foot'

// Percussion clef positions (the usual drum key): cymbals as x heads above, kick at the bottom.
export const KEY: Record<Pad, string> = {
  crash: 'a/5/x2', hh: 'g/5/x2', ride: 'f/5/x2', t1: 'e/5', t2: 'd/5', snare: 'c/5', t3: 'a/4', kick: 'f/4',
}

/** How one hit is written: its VexFlow key, plus an articulation glyph, a text mark, brackets (ghost) or a grace note (flam). */
export type Written = { key: string; artic?: string; text?: string; ghost?: boolean; flam?: boolean }

export function writtenNote(pad: Pad, art?: Art): Written {
  const key = KEY[pad]
  switch (art) {
    case 'open': return { key, artic: 'ah' } // small circle above
    case 'half': return { key, text: 'ø' }
    case 'foot': return { key: 'd/4/x2' } // x below the staff
    case 'accent': return { key, artic: 'a>' }
    case 'ghost': return { key, ghost: true }
    case 'rim': return { key: 'c/5/x2' }
    case 'xstick': return { key: 'c/5/cx' } // circled x
    case 'flam': return { key, flam: true }
    case 'bell': return { key: 'f/5/d2' } // diamond head
    case 'choke': return { key, text: "'" }
    default: return { key }
  }
}

/** Staff height of a key like 'g/5/x2': one step per letter. */
export const keyLine = (key: string) => {
  const [letter, octave] = key.split('/')
  return Number(octave) * 7 + 'cdefgab'.indexOf(letter)
}
```

- [ ] **Step 4: Run all web tests**

Run: `cd web && npx vitest run`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/notation.ts web/src/notation.test.ts
git commit -m "Notation: articulations on written hits, foot hi-hat with the kick"
```

---

### Task 6: Sheet view draws articulations and gets an edit mode

**Files:**
- Modify: `web/src/sheet.ts`
- Modify: `web/src/style.css` (after the `.sheet-page .miss` rule)

**Interfaces:**
- Consumes: `KEY`, `writtenNote`, `keyLine` (Task 5); `slotAt`, `BarBox`, `Slot`, `Grid` (Task 4).
- Produces (on `SheetView`):
  - `constructor(host: HTMLElement, chart: Chart, opts?: { edit?: boolean })` — edit: bars 1 … last + 1
  - `setChart(c: Chart): void` — re-notate and redraw, keeping the scroll position
  - `refresh(): void` — draw if not drawn or the width changed
  - `slotAtClient(clientX: number, clientY: number, grid: Grid): Slot | undefined`
  - `showHover(s?: Slot): void`
  - `keyAt(target: Element | null): string | undefined` — `"<time>|<pad>"` of the notehead under a click target
  - `select(key?: string): void`, `headRect(key: string): DOMRect | undefined`, `scrollToBar(n: number): void`

No unit tests (VexFlow needs a browser); the geometry it feeds is tested in Task 4. Checked in the browser in Task 8.

- [ ] **Step 1: Articulations.** In `sheet.ts`:

Imports become:

```ts
import {
  Annotation, Articulation, Beam, Dot, Formatter, GhostNote, GraceNote, GraceNoteGroup, Modifier, Parenthesis, Renderer, Stave, StaveNote, Stem,
  Tuplet, Voice, type Note as VfNote,
} from 'vexflow/bravura'
import { barAt, beatMs, chartLength, PAD_NAME, type Chart, type Note, type Pad } from './chart'
import { slotAt, type BarBox, type Grid, type Slot } from './edit'
import type { Judgment } from './judge'
import { duration, keyLine, notate, writtenNote, type Event, type NotatedBar } from './notation'
```

Delete `KEY` and `LOW_TO_HIGH` from `sheet.ts`. In `voice()`, replace from `const hits = ...` through `if (dots) ...` with:

```ts
          const hits = [...ev.hits].sort((a, b) => keyLine(writtenNote(a.pad, a.art).key) - keyLine(writtenNote(b.pad, b.art).key))
          const written = hits.map((h) => writtenNote(h.pad, h.art))
          const note = new StaveNote({
            keys: hits.length ? written.map((w) => w.key) : [up ? 'c/5' : 'f/4'],
            duration: d + (dots ? 'd' : '') + (hits.length ? '' : 'r'),
            clef: 'percussion',
            stemDirection: up ? Stem.UP : Stem.DOWN,
          })
          if (dots) Dot.buildAndAttach([note], { all: true })
          written.forEach((w, k) => {
            if (w.ghost) note.addModifier(new Parenthesis(Modifier.Position.LEFT), k).addModifier(new Parenthesis(Modifier.Position.RIGHT), k)
            if (w.artic) note.addModifier(new Articulation(w.artic).setPosition(up ? Modifier.Position.ABOVE : Modifier.Position.BELOW), k)
            if (w.text) note.addModifier(new Annotation(w.text).setVerticalJustification(Annotation.VerticalJustify.TOP), k)
            if (w.flam) note.addModifier(new GraceNoteGroup([new GraceNote({ keys: [w.key], duration: '8', slash: true, clef: 'percussion' })]), k)
          })
```

The rest of the loop (`written.push([note, { ...ev, hits }])` etc.) stays; rename the existing `written` array of the voice to `placedNotes` to avoid the name clash, and update its two uses (`placedNotes.push(...)`, `return { voice, beams, tuplets, written: placedNotes, beatStarts }`).

- [ ] **Step 2: Check it draws.** Run `cd web && npm run dev`, open a song in Play, switch to the Sheet view, then in the browser console run nothing — instead temporarily edit `data/songs/heathens.json` (dev data, git-ignored) to add `"art": "open"` to one hh note and `"art": "ghost"` to one snare note, reload. Expected: an `o` above that hi-hat, brackets around that snare. If `cx`/`d2` heads render as blank boxes, use `x3` for xstick and `d0` for bell (and update the Task 5 test). Revert the data file.

- [ ] **Step 3: Edit mode.** In `SheetView`:

`Placed` becomes:

```ts
type Placed = { number: number; start: number; line: number; y: number; top: number; spacing: number; xs: number[] } // xs: x of each beat's start, then the bar end; top: y of the top staff line
```

Fields: make `chart` and `bars` non-readonly, and add:

```ts
  private readonly edit: boolean
  private readonly hover: HTMLDivElement
  private keyOfEl = new Map<Element, string>()
  private selected?: string
```

Constructor:

```ts
  constructor(host: HTMLElement, chart: Chart, opts: { edit?: boolean } = {}) {
    this.chart = chart
    this.edit = !!opts.edit
    this.bars = this.notateAll()
    this.el = host.appendChild(document.createElement('div'))
    this.el.className = 'sheet-scroll'
    this.page = this.el.appendChild(document.createElement('div'))
    this.page.className = 'sheet-page'
    this.cursor = document.createElement('div')
    this.cursor.className = 'sheet-cursor'
    this.hover = document.createElement('div')
    this.hover.className = 'sheet-hover'
    this.hover.hidden = true
    this.hover.appendChild(document.createElement('span'))
  }

  /** Play: from the first note's bar to the last. Edit: from bar 1 to one empty bar past the end, so notes can go anywhere. */
  private notateAll() {
    const c = this.chart
    const last = Math.max(1, barAt(c, chartLength(c)))
    const first = this.edit ? 1 : Math.max(1, barAt(c, c.notes[0]?.time ?? 0))
    return notate(c, first, this.edit ? last + 1 : Math.max(first, last))
  }
```

Replace the start of `draw()`:

```ts
  draw(t: number, notes: Note[], results: readonly (Judgment | undefined)[]) {
    this.refresh()
    if (!this.width) return
    this.color(notes, results)
    this.follow(t)
  }

  /** Draws the sheet if it isn't drawn for this width yet. */
  refresh() {
    const w = this.page.clientWidth
    if (w && Math.abs(w - this.width) > 1) this.render(w)
  }

  setChart(c: Chart) {
    const top = this.el.scrollTop
    this.chart = c
    this.bars = this.notateAll()
    this.width = 0
    this.lastResults = undefined
    this.refresh()
    this.el.scrollTop = top
  }
```

In `render()`: add `this.keyOfEl.clear()` next to `this.heads.clear()`; replace the `this.placed.push(...)` with

```ts
      this.placed.push({
        number: bar.number, start: bar.start, line, y, top: stave.getYForLine(0), spacing: stave.getSpacingBetweenLines(),
        xs: [...xs, stave.getNoteEndX()],
      })
```

in the heads loop register the reverse map too:

```ts
          if (el) {
            const key = `${h.time}|${h.pad}`
            this.heads.set(key, [...(this.heads.get(key) ?? []), el])
            this.keyOfEl.set(el, key)
          }
```

and at the end of `render()` replace `this.page.appendChild(this.cursor)` with

```ts
    this.page.append(this.cursor, this.hover)
    if (this.selected) this.heads.get(this.selected)?.forEach((el) => el.classList.add('selected'))
```

Add the edit-mode methods before `render()`:

```ts
  private boxes(): BarBox[] {
    return this.placed.map(({ number, start, top, spacing, xs }) => ({ number, start, top, spacing, xs }))
  }

  /** The grid slot under a pointer, or nothing off the staves. */
  slotAtClient(clientX: number, clientY: number, grid: Grid): Slot | undefined {
    const r = this.page.getBoundingClientRect()
    return slotAt(this.boxes(), clientX - r.left, clientY - r.top, beatMs(this.chart.bpm), grid)
  }

  /** A faded note and the pad name where a click would add one. */
  showHover(s?: Slot) {
    this.hover.hidden = !s
    if (!s) return
    this.hover.style.transform = `translate(${s.x}px, ${s.y}px)`
    this.hover.firstElementChild!.textContent = PAD_NAME[s.pad]
  }

  /** `"<time>|<pad>"` of the notehead a click landed on. */
  keyAt(target: Element | null): string | undefined {
    for (let el = target; el && el !== this.page; el = el.parentElement) {
      const key = this.keyOfEl.get(el)
      if (key) return key
    }
    return undefined
  }

  select(key?: string) {
    if (this.selected) this.heads.get(this.selected)?.forEach((el) => el.classList.remove('selected'))
    this.selected = key
    if (key) this.heads.get(key)?.forEach((el) => el.classList.add('selected'))
  }

  headRect(key: string) {
    return this.heads.get(key)?.[0]?.getBoundingClientRect()
  }

  scrollToBar(n: number) {
    const p = this.placed.find((b) => b.number === n) ?? this.placed[0]
    if (p) this.el.scrollTo({ top: Math.max(0, p.y - LINE_H * 0.15) })
  }
```

- [ ] **Step 4: CSS** — add after `.sheet-page .miss`:

```css
.sheet-page .selected, .sheet-page .selected * { fill: #d48a00; stroke: #d48a00; }
.sheet-hover { position: absolute; left: -6px; top: -5px; width: 12px; height: 10px; border-radius: 50%; background: rgba(245, 166, 35, 0.5); pointer-events: none; }
.sheet-hover span { position: absolute; left: 16px; top: -9px; font-size: 11px; font-weight: 600; color: #7a4b00; white-space: nowrap; }
```

- [ ] **Step 5: Types, tests, build**

Run: `cd web && npm run build && npx vitest run`
Expected: build succeeds, all tests PASS. Play still shows the Sheet view as before (check one song in the browser).

- [ ] **Step 6: Commit**

```bash
git add web/src/sheet.ts web/src/style.css
git commit -m "Sheet view: draw articulations; edit mode with hit-testing, hover and selection"
```

---

### Task 7: Highway and tabs hint articulations

**Files:**
- Modify: `web/src/stage.ts` (`Highway.draw`)
- Modify: `web/src/tabs.ts` (`TabView.draw`)

**Interfaces:**
- Consumes: `noteLook` (Task 1).

`noteLook` is tested in Task 1; this task only applies it. Check visually.

- [ ] **Step 1: Highway.** In `stage.ts`, import `noteLook` from `./chart`. Replace the kick loop body and the pill loop body:

```ts
    for (const { n, faded } of visible) {
      if (n.pad !== 'kick') continue // kicks first: full-width bars behind the other notes
      const look = noteLook(n.art)
      g.globalAlpha = (faded ? 0.3 : 0.9) * look.alpha
      g.fillStyle = PAD_COLOR.kick
      g.beginPath()
      g.roundRect(4, yOf(n.time) - 5 * look.scale, w - 8, 10 * look.scale, 5 * look.scale)
      g.fill()
    }
    const pillW = Math.min(laneW - 10, 56)
    for (const { n, faded } of visible) {
      const lane = LANES.indexOf(n.pad)
      if (lane < 0) continue
      const look = noteLook(n.art)
      const pw = pillW * look.scale, ph = 14 * look.scale
      g.globalAlpha = (faded ? 0.3 : 1) * look.alpha
      g.beginPath()
      g.roundRect(lane * laneW + (laneW - pw) / 2, yOf(n.time) - ph / 2, pw, ph, ph / 2)
      if (look.hollow) (g.strokeStyle = PAD_COLOR[n.pad]), (g.lineWidth = 3), g.stroke()
      else (g.fillStyle = PAD_COLOR[n.pad]), g.fill()
    }
```

- [ ] **Step 2: Tabs.** In `tabs.ts`, import `noteLook` from `./chart`; replace the note-drawing body after `if (x < LABEL_W + r) return`:

```ts
      const look = noteLook(n.art)
      const rr = r * look.scale
      g.globalAlpha = (res ? 0.3 : 1) * look.alpha
      g.strokeStyle = g.fillStyle = PAD_COLOR[n.pad]
      g.beginPath()
      if (look.hollow) {
        g.arc(x, y, rr, 0, Math.PI * 2) // open hi-hat: a ring
        g.stroke()
      } else if (CYMBAL.has(n.pad)) {
        g.moveTo(x - rr, y - rr), g.lineTo(x + rr, y + rr)
        g.moveTo(x + rr, y - rr), g.lineTo(x - rr, y + rr)
        g.stroke()
      } else {
        g.arc(x, y, rr, 0, Math.PI * 2)
        g.fill()
      }
```

- [ ] **Step 3: Check.** `cd web && npm run build && npx vitest run` passes. With the same temporary `art` edits as Task 6 Step 2, the Vertical view shows a hollow hi-hat pill and a small dim snare; Horizontal a ring and a small dot. Revert the data file.

- [ ] **Step 4: Commit**

```bash
git add web/src/stage.ts web/src/tabs.ts
git commit -m "Highway and tabs: accent bigger, ghost smaller, open hi-hat hollow"
```

---

### Task 8: Editor screen: edit, select, articulations, undo, save

**Files:**
- Create: `web/src/editable.ts`
- Create: `web/src/screens/editor.ts`
- Modify: `web/src/main.ts` (route `#/edit/<id>/<bar>`)
- Modify: `web/src/screens/songs.ts` (use `isBuiltIn` from `editable.ts`; Edit button)
- Modify: `web/src/style.css` (editor styles at the end)

**Interfaces:**
- Consumes: Task 4 (`History`, `addNote`, `removeNote`, `movePad`, `setArt`, `noteAt`, `Grid`), Task 6 (`SheetView` edit API), `saveJson` (`api.ts`), `LIBRARY`.
- Produces: `canEdit(c: Chart): boolean`, `isBuiltIn(id: string): boolean` (`editable.ts`); `editorScreen(root: HTMLElement, chart: Chart, bar: number): () => void` with these hooks Tasks 9–10 extend: a `.editor-tools` row, a `current` bar variable, `onSaved(before: Chart, after: Chart)` call site in `save()`.

- [ ] **Step 1: `web/src/editable.ts`**

```ts
// Who may edit a song: the editor saves to the Mac, needs room (iPad or laptop), and can't change songs built into the app.

import { hasBackend } from './api'
import { DEMO_SONGS, GROOVES, type Chart } from './chart'
import { ROCK_SONGS } from './rock'

const BUILT_IN = new Set([...DEMO_SONGS, ...GROOVES, ...ROCK_SONGS.map(([c]) => c)].map((c) => c.id))

export const isBuiltIn = (id: string) => BUILT_IN.has(id)
export const canEdit = (c: Chart) => hasBackend() && !isBuiltIn(c.id) && matchMedia('(min-width: 700px)').matches
```

In `songs.ts`: delete its `BUILT_IN` const and the now-unused `DEMO_SONGS`, `GROOVES`, `ROCK_SONGS` imports if nothing else uses them; import `{ canEdit, isBuiltIn }` from `'../editable'`; change `readSongFile(..., (id) => BUILT_IN.has(id))` to `readSongFile(..., isBuiltIn)`. In `songRow`'s details, after the Play link add:

```ts
          ${canEdit(s) ? `<a class="btn" href="#/edit/${encodeURIComponent(s.id)}/1">Edit</a>` : ''}
```

- [ ] **Step 2: Route** in `main.ts`: import `editorScreen` from `'./screens/editor'` and add before the `results` branch:

```ts
  else if (screen === 'edit' && chart) leave = editorScreen(app, chart, Number(bar) || 1)
```

Update the route comment at the top: add `#/edit/<id>/<bar>`.

- [ ] **Step 3: `web/src/screens/editor.ts`**

```ts
// Song editor (iPad / laptop): the Sheet view made editable. Click the staff to add a note, click a note for its pad and
// articulation, double-click (double-tap) a note to remove it. Saves to the Mac; the old file is kept as .json.bak.

import { saveJson } from '../api'
import { ARTS, LIBRARY, PAD_NAME, barAt, beatMs, type Art, type Chart, type Pad } from '../chart'
import { History, addNote, movePad, noteAt, removeNote, setArt, type Grid } from '../edit'
import { canEdit } from '../editable'
import type { SheetView } from '../sheet'

const PADS = Object.keys(PAD_NAME) as Pad[]
const ART_NAME: Record<Art, string> = {
  open: 'Open', half: 'Half-open', foot: 'Foot', accent: 'Accent', ghost: 'Ghost', rim: 'Rim', xstick: 'Cross-stick', flam: 'Flam', bell: 'Bell', choke: 'Choke',
}
/** Letter keys for a selected note (Shift + letter: paint it onto every note clicked next). N = plain. */
const ART_KEY: Record<string, Art | null> = {
  n: null, o: 'open', h: 'half', p: 'foot', a: 'accent', g: 'ghost', r: 'rim', x: 'xstick', f: 'flam', b: 'bell', k: 'choke',
}
const GRIDS: [Grid, string][] = [[2, '1/8'], [4, '1/16'], [3, 'Triplet']]
const DOUBLE_TAP_MS = 350
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const icon = (path: string) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${path}</svg>`

export function editorScreen(root: HTMLElement, chart: Chart, bar: number) {
  if (!canEdit(chart)) {
    root.innerHTML = `<div class="screen"><p class="empty">Songs are edited on an iPad or the Mac, opened from the Mac. Songs built into the app can't be edited.</p>
      <a class="btn" href="#/songs">Back to songs</a></div>`
    return () => {}
  }
  root.innerHTML = `
    <div class="screen editor sheet-mode">
      <header class="editor-head">
        <a class="icon-btn" href="#/songs" data-act="back" aria-label="Back to songs">${icon('<path d="M15 6l-6 6 6 6"/>')}</a>
        <div class="play-title"><b>${esc(chart.title)}</b><span id="status"></span></div>
        <button class="icon-btn" data-act="undo" aria-label="Undo" title="Undo (⌘Z)">${icon('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>')}</button>
        <button class="icon-btn" data-act="redo" aria-label="Redo" title="Redo (⇧⌘Z)">${icon('<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>')}</button>
        <button class="btn btn-primary" data-act="save">Save</button>
      </header>
      <div class="highway"></div>
      <div class="editor-tools">
        <div class="segmented" role="group" aria-label="Grid">${GRIDS.map(([g, name]) => `<button data-grid="${g}">${name}</button>`).join('')}</div>
        <span class="editor-hint">Click to add · double-click to remove · click a note for pad and articulation</span>
      </div>
      <div class="editor-pop" role="dialog" aria-label="Note" hidden></div>
    </div>`

  const screen = root.querySelector<HTMLElement>('.editor')!
  const $ = <T extends HTMLElement>(sel: string) => screen.querySelector<T>(sel)!
  const pop = $('.editor-pop')
  const hist = new History(chart)
  const beat = beatMs(chart.bpm)
  let grid: Grid = 4
  let sheet: SheetView | undefined
  let selected: { time: number; pad: Pad } | undefined
  let brush: Art | null | undefined // undefined: off; null: paint "plain"
  let lastTap = { key: '', at: 0 }
  let current = bar // the bar being worked on (Tasks 9–10)
  let gone = false

  const keyOf = (n: { time: number; pad: Pad }) => `${n.time}|${n.pad}`
  const selectedNote = () => selected && hist.now.notes.find((n) => n.time === selected!.time && n.pad === selected!.pad)

  void import('../sheet').then(async (m) => {
    await m.sheetReady()
    if (gone) return
    sheet = new m.SheetView($('.highway'), hist.now, { edit: true })
    sheet.refresh()
    sheet.scrollToBar(bar)
  })

  function apply(c: Chart) {
    hist.push(c)
    redraw()
  }

  function redraw() {
    sheet?.setChart(hist.now)
    if (!selectedNote()) selected = undefined
    sheet?.select(selected && keyOf(selected))
    showPop()
    showStatus()
  }

  function select(n?: { time: number; pad: Pad }) {
    selected = n && { time: n.time, pad: n.pad }
    if (n) current = barAt(hist.now, n.time)
    sheet?.select(selected && keyOf(selected))
    showPop()
    showStatus()
  }

  function showStatus() {
    const edits = hist.dirty ? `${hist.edits} change${hist.edits === 1 ? '' : 's'}` : hist.edits ? 'Saved' : 'No changes'
    const paint = brush === undefined ? '' : ` · Painting ${brush ? ART_NAME[brush].toLowerCase() : 'plain'} (Esc stops)`
    $('#status').textContent = `Bar ${current} · ${edits}${paint}`
    screen.querySelectorAll<HTMLElement>('[data-grid]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.grid) === grid)))
  }

  function showPop() {
    const n = selectedNote()
    const r = n && sheet?.headRect(keyOf(n))
    pop.hidden = !r
    if (!n || !r) return
    pop.innerHTML = `
      <div class="pop-row" role="group" aria-label="Pad">${PADS.map((p) => `<button data-pad-to="${p}" aria-pressed="${p === n.pad}">${PAD_NAME[p]}</button>`).join('')}</div>
      <div class="pop-row" role="group" aria-label="Articulation">
        <button data-art="" aria-pressed="${!n.art}">Plain</button>${ARTS[n.pad].map((a) => `<button data-art="${a}" aria-pressed="${n.art === a}">${ART_NAME[a]}</button>`).join('')}</div>
      <button class="btn btn-quiet" data-act="delete">Delete note</button>`
    const box = screen.getBoundingClientRect()
    pop.style.left = `${Math.max(8, Math.min(r.left - box.left - 20, box.width - pop.offsetWidth - 8))}px`
    pop.style.top = `${r.bottom - box.top + 10}px`
  }

  async function save() {
    const before = LIBRARY.find((c) => c.id === chart.id) ?? chart
    const after: Chart = { ...hist.now, edited: true }
    if (!(await saveJson(`songs/${encodeURIComponent(after.id)}`, after)))
      return alert("The Mac couldn't save the song. Check that the Mac app is running, then save again.")
    const i = LIBRARY.findIndex((c) => c.id === after.id)
    if (i >= 0) LIBRARY[i] = after
    hist.markSaved()
    onSaved(before, after)
    showStatus()
  }

  /** Task 10 clears flags here. */
  function onSaved(_before: Chart, _after: Chart) {}

  const sheetArea = $('.highway')
  sheetArea.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && sheet) sheet.showHover(sheet.keyAt(e.target as Element) ? undefined : sheet.slotAtClient(e.clientX, e.clientY, grid))
  })
  sheetArea.addEventListener('pointerleave', () => sheet?.showHover())
  sheetArea.addEventListener('click', (e) => {
    if (!sheet) return
    const key = sheet.keyAt(e.target as Element)
    if (key) {
      const [t, p] = key.split('|')
      const n = { time: Number(t), pad: p as Pad }
      if (lastTap.key === key && e.timeStamp - lastTap.at < DOUBLE_TAP_MS) {
        lastTap = { key: '', at: 0 }
        selected = undefined
        return apply(removeNote(hist.now, n.time, n.pad))
      }
      lastTap = { key, at: e.timeStamp }
      if (brush !== undefined) return apply(setArt(hist.now, n.time, n.pad, brush ?? undefined))
      return select(n)
    }
    const s = sheet.slotAtClient(e.clientX, e.clientY, grid)
    if (!s) return select(undefined)
    const near = noteAt(hist.now, s.time, s.pad, beat / grid / 2)
    if (near) return select(near)
    current = barAt(hist.now, s.time)
    selected = undefined
    apply(addNote(hist.now, s.time, s.pad, brush ?? undefined))
  })

  screen.addEventListener('click', (e) => {
    const el = e.target as HTMLElement
    const g = el.closest<HTMLElement>('[data-grid]')?.dataset.grid
    if (g) return (grid = Number(g) as Grid), showStatus()
    const n = selectedNote()
    const to = el.closest<HTMLElement>('[data-pad-to]')?.dataset.padTo as Pad | undefined
    if (to && n) return (selected = { time: n.time, pad: to }), apply(movePad(hist.now, n.time, n.pad, to))
    const art = el.closest<HTMLElement>('[data-art]')?.dataset.art
    if (art !== undefined && n) return apply(setArt(hist.now, n.time, n.pad, (art || undefined) as Art | undefined))
    const act = el.closest<HTMLElement>('[data-act]')?.dataset.act
    if (act === 'delete' && n) (selected = undefined), apply(removeNote(hist.now, n.time, n.pad))
    else if (act === 'undo') hist.undo() && redraw()
    else if (act === 'redo') hist.redo() && redraw()
    else if (act === 'save') void save()
    else if (act === 'back' && hist.dirty && !confirm('Discard changes?')) e.preventDefault()
  })

  const onKey = (e: KeyboardEvent) => {
    const cmd = e.metaKey || e.ctrlKey
    const k = e.key.toLowerCase()
    if (cmd && k === 'z') return e.preventDefault(), (e.shiftKey ? hist.redo() : hist.undo()) && redraw()
    if (cmd && k === 's') return e.preventDefault(), void save()
    if (cmd || e.altKey) return
    if (e.key === 'Escape') return (brush = undefined), select(undefined)
    const n = selectedNote()
    if (n && (e.key === 'Delete' || e.key === 'Backspace')) return e.preventDefault(), (selected = undefined), apply(removeNote(hist.now, n.time, n.pad))
    if (!(k in ART_KEY)) return
    if (e.shiftKey) return (brush = ART_KEY[k]), showStatus()
    if (n) apply(setArt(hist.now, n.time, n.pad, ART_KEY[k] ?? undefined))
  }
  addEventListener('keydown', onKey)
  const onResize = () => (sheet?.refresh(), showPop())
  addEventListener('resize', onResize)

  showStatus()
  return () => {
    gone = true
    removeEventListener('keydown', onKey)
    removeEventListener('resize', onResize)
  }
}
```

- [ ] **Step 4: CSS** — append to `web/src/style.css`:

```css
/* Song editor (iPad / laptop) */
.screen.editor { max-width: none; position: relative; gap: 10px; }
.editor-head { display: flex; align-items: center; gap: 8px; }
.editor-head .play-title { flex: 1; min-width: 0; }
.editor-head .btn { min-height: 44px; }
.editor .highway { position: relative; flex: 1; min-height: 0; border-radius: 10px; }
.editor .sheet-page { cursor: crosshair; }
.editor-tools { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; flex: none; }
.editor-hint { margin-left: auto; font-size: 13px; color: var(--muted); }
.editor-pop {
  position: absolute; z-index: 5; display: flex; flex-direction: column; gap: 6px; padding: 8px; max-width: 520px;
  border-radius: 12px; background: var(--surface); border: 1px solid var(--surface-2);
}
.pop-row { display: flex; flex-wrap: wrap; gap: 4px; }
.pop-row button { height: 32px; padding: 0 10px; border: 0; border-radius: 8px; background: var(--surface-2); font-size: 13px; cursor: pointer; }
.pop-row button[aria-pressed="true"] { background: var(--accent); color: var(--on-accent); }
```

If `.segmented` buttons don't show their pressed state, check how `.segmented` is styled for the pause sheet and use the same `aria-pressed` selector.

- [ ] **Step 5: Build and test**

Run: `cd web && npm run build && npx vitest run`
Expected: build succeeds, all tests PASS.

- [ ] **Step 6: Check in the browser** (dev run: `cd mac/DrumHero.AppHost && dotnet run --launch-profile http`, open the Vite URL on the Mac, a window ≥ 700 px wide). On an imported song (e.g. one in `data/songs/`):
  - Songs → open the song → Edit. The sheet shows from bar 1 with one empty bar at the end.
  - Hover shows a faded note with the pad name; click adds it; status says "1 change".
  - Click a note: popover with pads and articulations. Pick Open on a hi-hat: an `o` appears. Pick Tom 1 on a snare: it moves.
  - Double-click a note: removed. ⌘Z / ⇧⌘Z undo and redo. Delete removes the selected note. Shift+G then clicking snares makes them ghosts; Esc stops.
  - Save: status "Saved"; `data/songs/<file>.json` has `"edited":true` and the change; `<id>.json.bak` holds the old file. Play the song: the change is there.
  - Back with unsaved changes asks "Discard changes?".
  - A built-in song (e.g. Backbeat Basics) has no Edit button; a window narrower than 700 px shows no Edit button.

Fix what's broken, then rerun Step 5.

- [ ] **Step 7: Commit**

```bash
git add web/src/editable.ts web/src/screens/editor.ts web/src/main.ts web/src/screens/songs.ts web/src/style.css
git commit -m "Song editor: edit notes and articulations in the Sheet view, undo, save to the Mac"
```

---

### Task 9: Play from here and Loop bar in the editor

**Files:**
- Modify: `web/src/screens/editor.ts`
- Modify: `web/src/style.css`

**Interfaces:**
- Consumes: `SongClock` (`clock.ts`: `startFrom(ms)`, `pause()`, `running`, `at()`, `setTrack(buf, startMs)`, `stopTrack()`, `tickMetronome(nowMs, untilMs, on)`, `rate`), `loadTrack`, `unlockAudio`, `audio` (`audio.ts`), `VideoMusic` (`youtube.ts`: `new VideoMusic(el, id)`, `unlock()`, `follow(sec | null, rate)`, `destroy()`), `musicStartMs`, `metronomeOn`, `visualMs` (`stage.ts`), `barStart`, `barMsOf`, `chartLength`, `totalBars` (`chart.ts`).
- Produces: toolbar buttons `data-act="prev" | "next" | "play" | "loop"`; keys ←/→ (bar), Space (play/stop), L (loop).

Spec note: the spec says ←/→ move by line; this plan moves by bar (the loop and "Play from here" work on the current bar, so a bar step is what's useful). Update the spec's Keys line when committing.

- [ ] **Step 1: Toolbar.** In the editor HTML, put these before the Grid group in `.editor-tools`, and add a video box after `.highway`:

```ts
        <button class="icon-btn" data-act="prev" aria-label="Previous bar" title="Previous bar (←)">${icon('<path d="M15 6l-6 6 6 6"/>')}</button>
        <button class="btn" data-act="play" title="Play from here (Space)"></button>
        <button class="btn" data-act="loop" title="Loop this bar (L)"></button>
        <button class="icon-btn" data-act="next" aria-label="Next bar" title="Next bar (→)">${icon('<path d="M9 6l6 6-6 6"/>')}</button>
```

```ts
      <div class="editor-video"></div>
```

- [ ] **Step 2: Clock, music and the frame loop.** Add imports:

```ts
import { audio, loadTrack, unlockAudio } from '../audio'
import { SongClock } from '../clock'
import { metronomeOn, musicStartMs, visualMs } from '../stage'
import { VideoMusic } from '../youtube'
```

and `barMsOf, barStart, chartLength, totalBars` to the `../chart` import. After `let gone = false`:

```ts
  const clock = new SongClock(chart.bpm)
  const yt = chart.audio ? undefined : chart.youtube
  const video = yt ? new VideoMusic($('.editor-video'), yt.id) : undefined
  if (chart.audio) void loadTrack(chart.audio).then((b) => !gone && clock.setTrack(b, musicStartMs(chart)))
  let loop: [number, number] | undefined // chart ms: loop start, loop end
  const NONE: never[] = [] // no judgments in the editor; one array, so the sheet doesn't recolour every frame
  let raf = 0

  /** Starts a bar before `bar` so the metronome counts in. */
  function play(fromBar: number, loopIt: boolean) {
    const c = hist.now
    loop = loopIt ? [barStart(c, fromBar), barStart(c, fromBar + 1)] : undefined
    video?.unlock()
    void unlockAudio().then(() => {
      if (gone) return
      clock.startFrom(Math.max(0, barStart(c, fromBar) - barMsOf(c)))
      showTools()
    })
  }

  function stop() {
    clock.pause()
    loop = undefined
    showTools()
  }

  function goTo(n: number) {
    current = Math.max(1, Math.min(totalBars(hist.now) + 1, n))
    sheet?.scrollToBar(current)
    showStatus()
  }

  function showTools() {
    $('[data-act="play"]').textContent = clock.running && !loop ? 'Stop' : 'Play from here'
    $('[data-act="loop"]').textContent = clock.running && loop ? 'Stop loop' : 'Loop bar'
  }

  function frame() {
    raf = requestAnimationFrame(frame)
    const t = clock.at()
    video?.follow(clock.running ? (t - musicStartMs(chart)) / 1000 : null, clock.rate)
    if (!clock.running) return
    if (loop && t >= loop[1]) return clock.startFrom(loop[0])
    if (!loop && t > chartLength(hist.now) + 1500) return stop()
    clock.tickMetronome(t, loop ? loop[1] : Infinity, metronomeOn())
    sheet?.draw(t + visualMs(), hist.now.notes, NONE)
  }
  raf = requestAnimationFrame(frame)
```

In the screen click handler add (before `act === 'delete'`):

```ts
    if (act === 'play') return clock.running && !loop ? stop() : play(current, false)
    if (act === 'loop') return clock.running && loop ? stop() : play(current, true)
    if (act === 'prev') return goTo(current - 1)
    if (act === 'next') return goTo(current + 1)
```

In `onKey`, after the `Escape` line:

```ts
    if (e.key === 'ArrowLeft') return e.preventDefault(), goTo(current - 1)
    if (e.key === 'ArrowRight') return e.preventDefault(), goTo(current + 1)
    if (e.key === ' ') return e.preventDefault(), clock.running && !loop ? stop() : play(current, false)
    if (k === 'l' && !e.shiftKey) return clock.running && loop ? stop() : play(current, true)
```

Call `showTools()` next to the final `showStatus()`. In the cleanup add:

```ts
    cancelAnimationFrame(raf)
    clock.stopTrack()
    video?.destroy()
    if (!clock.running) void audio().resume()
```

- [ ] **Step 3: CSS** — append:

```css
.editor-video:empty { display: none; }
.editor-video { position: absolute; right: 16px; bottom: 70px; width: 200px; height: 200px; z-index: 4; border-radius: 8px; overflow: hidden; }
.editor-video iframe { width: 100%; height: 100%; border: 0; }
```

- [ ] **Step 4: Build, test, check**

Run: `cd web && npm run build && npx vitest run` — passes. In the browser: select a note in bar 5, Loop bar: one bar of clicks, then bar 5 repeats with music and the cursor; add a note while it loops: it shows at once. Space plays from the current bar to the end; ←/→ move the bar and scroll. Leaving the editor stops the sound. A YouTube song shows the 200×200 player.

- [ ] **Step 5: Commit** (also change the spec's Keys line `←/→ line` to `←/→ bar`)

```bash
git add web/src/screens/editor.ts web/src/style.css docs/superpowers/specs/2026-12-18-song-editor-design.md
git commit -m "Song editor: play from here and loop the current bar"
```

---

### Task 10: Flag this bar (phone) and the editor's flags

**Files:**
- Create: `web/src/flags.ts`
- Create: `web/src/flags.test.ts`
- Modify: `web/src/main.ts` (load flags at start)
- Modify: `web/src/screens/play.ts` (pause sheet: Flag this bar, Edit here)
- Modify: `web/src/screens/songs.ts` (Edit opens at the first flag)
- Modify: `web/src/screens/editor.ts` (Next flag, clear flag, clear on save)
- Modify: `protocol.md` (docs table: `flags`)

**Interfaces:**
- Consumes: `getJson`, `putJson`, `hasBackend` (`api.ts`), `changedBars` (Task 4), `canEdit`, `isBuiltIn` (Task 8).
- Produces: `type Flags = Record<string, number[]>`, `withFlag(f, id, bar): Flags`, `withoutFlags(f, id, bars): Flags`, `flagsOf(id): number[]`, `flagBar(id, bar)`, `unflagBars(id, bars)`, `loadFlags(): Promise<void>`.

- [ ] **Step 1: Write the failing tests** (`web/src/flags.test.ts`)

```ts
import { describe, expect, it } from 'vitest'
import { withFlag, withoutFlags } from './flags'

describe('flags', () => {
  it('adds a bar once, in order', () => {
    expect(withFlag(withFlag(withFlag({}, 's', 18), 's', 17), 's', 18)).toEqual({ s: [17, 18] })
  })

  it('removes bars and drops a song with none left', () => {
    expect(withoutFlags({ s: [17, 18], t: [3] }, 's', [17])).toEqual({ s: [18], t: [3] })
    expect(withoutFlags({ s: [17], t: [3] }, 's', [17, 40])).toEqual({ t: [3] })
    expect(withoutFlags({ t: [3] }, 's', [1])).toEqual({ t: [3] })
  })
})
```

- [ ] **Step 2: Run to see them fail**

Run: `cd web && npx vitest run src/flags.test.ts` — FAIL (module not found).

- [ ] **Step 3: Implement** `web/src/flags.ts`

```ts
// Bars flagged as wrong while playing (often on the phone), to fix later in the editor. Stored on the Mac: doc `flags`.

import { getJson, putJson } from './api'

export type Flags = Record<string, number[]>

let flags: Flags = {}

export const withFlag = (f: Flags, id: string, bar: number): Flags => ({
  ...f,
  [id]: [...new Set([...(f[id] ?? []), bar])].sort((a, b) => a - b),
})

export function withoutFlags(f: Flags, id: string, bars: number[]): Flags {
  const { [id]: mine = [], ...rest } = f
  const left = mine.filter((b) => !bars.includes(b))
  return left.length ? { ...rest, [id]: left } : rest
}

export const flagsOf = (id: string) => flags[id] ?? []

export function flagBar(id: string, bar: number) {
  flags = withFlag(flags, id, bar)
  putJson('docs/flags', flags)
}

export function unflagBars(id: string, bars: number[]) {
  if (!bars.some((b) => flagsOf(id).includes(b))) return
  flags = withoutFlags(flags, id, bars)
  putJson('docs/flags', flags)
}

export async function loadFlags() {
  const r = await getJson<Record<string, unknown>>('docs/flags')
  if (r && typeof r === 'object')
    flags = Object.fromEntries(Object.entries(r).filter(([, v]) => Array.isArray(v) && v.every(Number.isInteger))) as Flags
}
```

Run `cd web && npx vitest run src/flags.test.ts` — PASS.

- [ ] **Step 4: Load at start** — in `main.ts` import `loadFlags` from `'./flags'` and add it to the `Promise.all([...])` list.

- [ ] **Step 5: Pause sheet** — in `play.ts` import `hasBackend` from `'../api'`, `flagBar` from `'../flags'`, `canEdit, isBuiltIn` from `'../editable'`. After the existing `.btn-row` div add:

```html
          <div class="btn-row" id="fix-row">
            <button class="btn" data-act="flag">Flag this bar</button>
            <a class="btn" id="edit-here" href="#">Edit here</a>
          </div>
```

In `setState`, after the `for (const sel of ['#practice', '.btn-row'])` line (its `$` is `querySelector`, so it only reaches the first `.btn-row`; this row is shown and hidden by the last line below), add:

```ts
    $('[data-act="flag"]').hidden = !hasBackend() || isBuiltIn(chart.id)
    $('[data-act="flag"]').textContent = 'Flag this bar'
    $('#edit-here').hidden = !canEdit(chart)
    $<HTMLAnchorElement>('#edit-here').href = `#/edit/${encodeURIComponent(chart.id)}/${bar}`
    $('#fix-row').hidden = s !== 'paused' || ($('[data-act="flag"]').hidden && $('#edit-here').hidden)
```

In the click handler add:

```ts
    else if (act === 'flag') flagBar(chart.id, barNow(clock.at())), ($('[data-act="flag"]').textContent = `Bar ${barNow(clock.at())} flagged`)
```

- [ ] **Step 6: Songs** — in `songs.ts` import `flagsOf` from `'../flags'`; the Edit link becomes:

```ts
          ${canEdit(s) ? `<a class="btn" href="#/edit/${encodeURIComponent(s.id)}/${flagsOf(s.id)[0] ?? 1}">Edit${flagsOf(s.id).length ? ` · ${flagsOf(s.id).length} flagged` : ''}</a>` : ''}
```

- [ ] **Step 7: Editor** — in `editor.ts` import `{ flagsOf, unflagBars }` from `'../flags'` and `changedBars` from `'../edit'`. Add to `.editor-tools`, after the Next bar button:

```ts
        <button class="btn" data-act="flag-next" hidden></button>
        <button class="btn btn-quiet" data-act="unflag" hidden>Unflag bar</button>
```

Replace `onSaved` and extend `showStatus`:

```ts
  /** A flagged bar that was changed is fixed: its flag goes. */
  function onSaved(before: Chart, after: Chart) {
    unflagBars(chart.id, changedBars(before, after))
  }
```

At the end of `showStatus()`:

```ts
    const flagged = flagsOf(chart.id)
    $('[data-act="flag-next"]').hidden = !flagged.length
    $('[data-act="flag-next"]').textContent = `Next flag · ${flagged.length}`
    $('[data-act="unflag"]').hidden = !flagged.includes(current)
```

In the screen click handler, with the other `act` branches:

```ts
    if (act === 'flag-next') {
      const flagged = flagsOf(chart.id)
      return goTo(flagged.find((b) => b > current) ?? flagged[0])
    }
    if (act === 'unflag') return unflagBars(chart.id, [current]), showStatus()
```

- [ ] **Step 8: Document** — in `protocol.md`, docs table, add:

```markdown
| `flags` | `{ "<chart id>": [17, 18] }` bars flagged as wrong in Play's pause sheet; the editor opens at the first and clears a bar's flag when that bar is saved changed (or with Unflag bar). | UI |
```

- [ ] **Step 9: Build, test, check**

Run: `cd web && npm run build && npx vitest run` — passes. In the browser: in Play, pause on bar 12 → Flag this bar → "Bar 12 flagged"; `data/docs/flags.json` has it. Songs → Edit shows "1 flagged" and opens at bar 12; Next flag is shown; change a note in bar 12, Save: the flag is gone. On a narrow window (< 700 px): the pause sheet shows Flag this bar but no Edit here.

- [ ] **Step 10: Commit**

```bash
git add web/src/flags.ts web/src/flags.test.ts web/src/main.ts web/src/screens/play.ts web/src/screens/songs.ts web/src/screens/editor.ts protocol.md
git commit -m "Flag bars in Play; editor opens at flags and clears them when fixed"
```

---

### Task 11: Final check

- [ ] **Step 1:** `dotnet test DrumHero.slnx` and `cd web && npx vitest run && npm run build` — all pass.
- [ ] **Step 2:** In the Mac window (`cd mac/DrumHero.AppHost && dotnet run --launch-profile http`): open an imported song, edit two notes and one articulation, Save, quit and restart the app: the edits are there, and the `.mid` import didn't overwrite them.
- [ ] **Step 3:** Standalone build (`cd web && npm run preview`, served over https or not via the Mac): no Edit, no Flag buttons, Play still works with the demo songs.
- [ ] **Step 4:** Update `CLAUDE.md` "Songs" with one line: `- Fix a song in the editor (Sheet view, iPad/laptop): Songs → Edit, or Edit here in Play's pause sheet; the phone flags bars. Spec: docs/superpowers/specs/2026-12-18-song-editor-design.md.` Commit:

```bash
git add CLAUDE.md
git commit -m "CLAUDE.md: song editor"
```
