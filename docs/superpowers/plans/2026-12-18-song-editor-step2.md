# Song editor, step 2: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the original drum sheet above the song in the editor (following the bar being edited), let the user add sheet images, and record a bar from the kit.

**Architecture:** The backend stores sheet files in `sheets/<id>/` and serves them (storage only). The drum-sheet skill saves the page images and a `lines.json` map (staff line → bars) and keeps articulations. The web side gets `web/src/sheetstrip.ts` (pure line maths, unit-tested, plus a small DOM class) and a pure `recordBar()` in `edit.ts`; `screens/editor.ts` wires both in.

**Tech Stack:** TypeScript + Vite + Vitest (web), .NET 10 ASP.NET Core + xUnit (Mac), stdlib Python + macOS `sips` (skill).

Spec: `docs/superpowers/specs/2026-12-18-song-editor-design.md`, "Build order" step 2. Step 1 (editor, articulations, Save with backup, flags) is merged.

## Global Constraints

- Low latency first: nothing here touches the hit path (MIDI callback → WebSocket). Sheet files load when the editor opens, never during Play.
- Storage only in the backend: no game logic, no image processing. Every name that comes from the network is checked before it becomes a path.
- Sheet folder: `sheets/<id>/` in the data folder, next to `songs/` and `docs/`. `<id>` is a song id (`[A-Za-z0-9_-]{1,60}`).
- Sheet files: `lines.json`, and images named `[A-Za-z0-9_-]{1,60}.(png|jpg|jpeg|webp)`. The app and the skill always write pages as `page-1.png`, `page-2.png`, ….
- Image upload limit: 10 MB (`10 << 20` bytes).
- `lines.json`: `[{ "page": 1, "x": 0, "y": 412, "w": 1920, "h": 105, "firstBar": 17, "lastBar": 20 }, …]`, pixel units of the page image. Bar numbers are the sheet's own: bar 1 = the first bar of the sheet = the song's bar 1 (the empty count-in bar before it has no number).
- Real sheets are copyrighted: they stay in the data folder; never in the repo, `web/` or GitHub Pages.
- Record bar: one count-in bar before every pass (like Loop bar); hits snap to the current grid at the calibrated offset (`offsetMs()`); articulations are not recorded; stops on Stop/Esc or after 4 passes; keeps the last full pass; undo reverts it as one step.
- No new dependencies. No frameworks. Keep it small (CLAUDE.md).
- Every user-visible string: sentence case, no "please", no "!".
- Commit after each task; the message ends with your own session's `Co-Authored-By:` line.

Commands: web tests `cd web && npx vitest run`, web types `cd web && npx tsc --noEmit`, web build `cd web && npm run build`, .NET tests `dotnet test DrumHero.slnx` (from the repo root; if `dotnet` is not found: `export PATH="$HOME/.dotnet:$PATH" DOTNET_ROOT="$HOME/.dotnet"`), skill test `python3 .claude/skills/drum-sheet/drumsheet.py selftest`.

---

### Task 1: Sheet files in the backend

**Files:**
- Modify: `mac/DrumHero.Server/Store.cs`
- Modify: `mac/DrumHero.Server/ServerApp.cs` (after the `/api/songs/audio/{file}` route)
- Test: `mac/DrumHero.Tests/ApiTests.cs` (add two facts at the end of the class)
- Modify: `protocol.md` (section "HTTP `/api` (storage)")

**Interfaces:**
- Produces (HTTP): `GET /api/sheets/{id}/{file}` → the file (`image/png`, `image/jpeg`, `image/webp`, `application/json`) or 404. `PUT /api/sheets/{id}/{file}` (images only, body = raw bytes) → 204; 400 bad id/name; 413 over 10 MB.
- Produces (C#): `Store.MaxSheetBytes`, `Store.SheetTypes`, `Store.IsSheetImage(string)`, `Store.SheetPath(string id, string file)`, `Store.WriteSheetImage(string id, string file, byte[] bytes)`.

- [ ] **Step 1: Write the failing tests** (append inside `public class ApiTests`)

```csharp
    [Fact]
    public async Task Sheet_images_round_trip_and_lines_json_is_served()
    {
        var png = new byte[] { 0x89, 0x50, 0x4E, 0x47, 1, 2, 3 };
        Assert.Equal(HttpStatusCode.NotFound, (await _http.GetAsync("/api/sheets/s/lines.json")).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await _http.PutAsync("/api/sheets/s/page-1.png", new ByteArrayContent(png))).StatusCode);
        var got = await _http.GetAsync("/api/sheets/s/page-1.png");
        Assert.Equal("image/png", got.Content.Headers.ContentType!.MediaType);
        Assert.Equal(png, await got.Content.ReadAsByteArrayAsync());
        Assert.True(File.Exists(Path.Combine(_data, "sheets", "s", "page-1.png")));

        File.WriteAllText(Path.Combine(_data, "sheets", "s", "lines.json"), "[]"); // the skill writes it
        Assert.Equal("[]", await _http.GetStringAsync("/api/sheets/s/lines.json"));
    }

    [Fact]
    public async Task Sheet_calls_reject_bad_names_and_big_images()
    {
        Assert.Equal(HttpStatusCode.BadRequest, (await _http.PutAsync("/api/sheets/s/lines.json", new StringContent("[]"))).StatusCode); // only images are uploaded
        Assert.Equal(HttpStatusCode.BadRequest, (await _http.PutAsync("/api/sheets/s/page.gif", new ByteArrayContent([1]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await _http.PutAsync("/api/sheets/a.b/page-1.png", new ByteArrayContent([1]))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _http.GetAsync("/api/sheets/s/..%2F..%2Fdocs%2Fprogress.json")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _http.GetAsync("/api/sheets/s/notes.txt")).StatusCode);
        var big = await _http.PutAsync("/api/sheets/s/page-1.png", new ByteArrayContent(new byte[Store.MaxSheetBytes + 1]));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, big.StatusCode);
        Assert.False(Directory.Exists(Path.Combine(_data, "sheets", "s")));
    }
```

- [ ] **Step 2: Run them to see them fail**

Run: `dotnet test DrumHero.slnx --filter "FullyQualifiedName~Sheet_"`
Expected: build error (`Store.MaxSheetBytes` does not exist).

- [ ] **Step 3: Add the storage to `Store.cs`**

Update the class comment's first line to mention sheets: `/// Storage: plain files in a data folder. `docs/<name>.json` for settings and progress, `songs/*.json` for charts, `sheets/<id>/` for a song's original sheet.`

Add a field next to `_songs`:

```csharp
    readonly string _sheets;
```

In the constructor, after the `_songs` line:

```csharp
        _sheets = Directory.CreateDirectory(Path.Combine(dataDir, "sheets")).FullName;
```

Add these members after `AudioPath`:

```csharp
    public const int MaxSheetBytes = 10 << 20; // one screenshot of a sheet page

    /// Files a sheet folder serves, by extension.
    public static readonly IReadOnlyDictionary<string, string> SheetTypes = new Dictionary<string, string>
    {
        [".png"] = "image/png", [".jpg"] = "image/jpeg", [".jpeg"] = "image/jpeg", [".webp"] = "image/webp", [".json"] = "application/json",
    };

    /// An image name in a sheet folder (`page-1.png`): plain name, image extension. Comes from the network.
    public static bool IsSheetImage(string file) => SheetImageRegex().IsMatch(file);

    /// Full path of `sheets/<id>/<file>` (lines.json or an image), or null.
    public string? SheetPath(string id, string file)
    {
        if (!IsValidSongId(id) || (file != "lines.json" && !IsSheetImage(file))) return null;
        var path = Path.Combine(_sheets, id, file);
        return File.Exists(path) ? path : null;
    }

    /// Saves an image into `sheets/<id>/`, atomically. The UI's Add sheet image uses it.
    public void WriteSheetImage(string id, string file, byte[] bytes)
    {
        if (!IsValidSongId(id) || !IsSheetImage(file)) throw new ArgumentException($"Bad sheet file: {id}/{file}");
        var path = Path.Combine(Directory.CreateDirectory(Path.Combine(_sheets, id)).FullName, file);
        lock (_write)
        {
            var tmp = path + ".tmp";
            File.WriteAllBytes(tmp, bytes);
            File.Move(tmp, path, overwrite: true);
        }
    }
```

Add the regex next to the others at the bottom:

```csharp
    [GeneratedRegex(@"^[A-Za-z0-9_-]{1,60}\.(png|jpg|jpeg|webp)$")]
    private static partial Regex SheetImageRegex();
```

- [ ] **Step 4: Add the routes to `ServerApp.cs`** (right after the `MapGet("/api/songs/audio/{file}", …)` statement)

```csharp
        app.MapGet("/api/sheets/{id}/{file}", (string id, string file, Store store) =>
            store.SheetPath(id, file) is { } path
                ? Results.File(path, Store.SheetTypes[Path.GetExtension(path).ToLowerInvariant()])
                : Results.NotFound());
        app.MapPut("/api/sheets/{id}/{file}", async (string id, string file, HttpRequest request, Store store) =>
        {
            if (!Store.IsValidSongId(id) || !Store.IsSheetImage(file)) return Results.BadRequest();
            if (request.ContentLength > Store.MaxSheetBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            using var body = new MemoryStream();
            await request.Body.CopyToAsync(body, request.HttpContext.RequestAborted);
            if (body.Length > Store.MaxSheetBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            store.WriteSheetImage(id, file, body.ToArray());
            return Results.NoContent();
        });
```

- [ ] **Step 5: Run the tests**

Run: `dotnet test DrumHero.slnx`
Expected: all pass (30 tests: 28 before + 2 new).

- [ ] **Step 6: Document it in `protocol.md`**

Add two rows to the `| Call | Does |` table, after the `GET /api/songs/audio/{file}` row:

```markdown
| `GET /api/sheets/{id}/{file}` | A file of a song's original sheet from `sheets/<id>/`: `lines.json` or an image (`[A-Za-z0-9_-]{1,60}` + `.png` `.jpg` `.jpeg` `.webp`); 404 otherwise. |
| `PUT /api/sheets/{id}/{file}` | Saves an image there (body: the image bytes, ≤ 10 MB; 400 for a bad id or name, `lines.json` included). The editor's Add sheet image uses it. |
```

Then add a section after "Song file" (before "MIDI import"):

```markdown
### Original sheet (`sheets/<id>/`)

The drum sheet a song was transcribed from, shown above the song in the editor. Written by the drum-sheet skill (or the editor's Add sheet image), read by the editor. Copyrighted: stays in the data folder.

- `page-1.png`, `page-2.png`, …: the sheet pages.
- `lines.json` (optional): where each staff line is, so the editor shows the line with the bar being edited.

```json
[{ "page": 1, "x": 0, "y": 412, "w": 1920, "h": 105, "firstBar": 17, "lastBar": 20 }]
```

Pixels of that page image. Bars are the sheet's own numbers, which are the song's: bar 1 is the first bar after the count-in. Without `lines.json` the editor shows the pages and lets you pan freely.
```

(`sheets/<id>.json`, the skill's transcription, stays where it is; it is not served.)

- [ ] **Step 7: Commit**

```bash
git add mac/DrumHero.Server/Store.cs mac/DrumHero.Server/ServerApp.cs mac/DrumHero.Tests/ApiTests.cs protocol.md
git commit -m "Backend: serve and save a song's original sheet files"
```

---

### Task 2: Drum-sheet skill keeps articulations and saves the sheet for the editor

**Files:**
- Modify: `.claude/skills/drum-sheet/drumsheet.py`
- Modify: `.claude/skills/drum-sheet/SKILL.md`
- Modify: `docs/superpowers/specs/2026-12-18-song-editor-design.md` (section "Original sheet", one sentence)

**Interfaces:**
- Consumes: the `art` values and per-pad rules from step 1 (`web/src/chart.ts` `ARTS`): hh: open, half, foot, accent · snare: ghost, accent, rim, xstick, flam · ride: bell, accent · crash: choke, accent · kick, t1, t2, t3: accent.
- Produces: transcription rows accept articulation letters; chart notes get `"art"`. New commands `drumsheet.py pages <id> <image>… [--data DIR]` and `drumsheet.py lines <id> [--data DIR]`.

- [ ] **Step 1: Write the failing selftest additions**

In `selftest()`, after the existing `assert ch["notes"][-1]["time"] == 10000` line, add:

```python
    # articulation letters: o open, h half, p foot, a accent, g ghost, r rim, c cross-stick, f flam, b bell, k choke
    art = build({"id": "a", "title": "A", "genre": "Test", "bpm": 120,
                 "bars": [{"hh": "xoxh", "snare": "..g.", "ride": "b...", "kick": "a..."}]})
    assert {"time": 2000, "pad": "hh"} in art["notes"], art["notes"]
    assert {"time": 2500, "pad": "hh", "art": "open"} in art["notes"]
    assert {"time": 3500, "pad": "hh", "art": "half"} in art["notes"]
    assert {"time": 3000, "pad": "snare", "art": "ghost"} in art["notes"]
    assert {"time": 2000, "pad": "ride", "art": "bell"} in art["notes"]
    assert {"time": 2000, "pad": "kick", "art": "accent"} in art["notes"]
    try:
        build({"id": "b", "title": "B", "genre": "Test", "bpm": 120, "bars": [{"kick": "o..."}]})
        raise AssertionError("a kick can't be open")
    except SystemExit:
        pass
    # lines.json check
    assert not check_lines([{"page": 1, "x": 0, "y": 10, "w": 100, "h": 20, "firstBar": 1, "lastBar": 4},
                            {"page": 1, "x": 0, "y": 40, "w": 100, "h": 20, "firstBar": 5, "lastBar": 8}], {1})
    assert check_lines([{"page": 2, "x": 0, "y": 10, "w": 100, "h": 20, "firstBar": 1, "lastBar": 4}], {1})  # no page 2
    assert check_lines([{"page": 1, "x": 0, "y": 10, "w": 100, "h": 20, "firstBar": 1, "lastBar": 4},
                        {"page": 1, "x": 0, "y": 40, "w": 100, "h": 20, "firstBar": 6, "lastBar": 8}], {1})  # bar 5 missing
```

- [ ] **Step 2: Run it to see it fail**

Run: `python3 .claude/skills/drum-sheet/drumsheet.py selftest`
Expected: `AssertionError` (the `o` is read as a rest today, so there is no open hh note).

- [ ] **Step 3: Implement articulations in `build`**

Near the top, after `PADS = {…}`:

```python
# Articulation letters in a transcription row (x = plain hit). Same names and per-pad rules as the game (web/src/chart.ts ARTS).
ART_LETTERS = {"o": "open", "h": "half", "p": "foot", "a": "accent", "g": "ghost", "r": "rim", "c": "xstick",
               "f": "flam", "b": "bell", "k": "choke"}
ARTS = {"hh": {"open", "half", "foot", "accent"}, "snare": {"ghost", "accent", "rim", "xstick", "flam"},
        "ride": {"bell", "accent"}, "crash": {"choke", "accent"}, "kick": {"accent"}, "t1": {"accent"}, "t2": {"accent"},
        "t3": {"accent"}}
```

In `build`, replace the inner loop

```python
            for i, ch in enumerate(row):
                if ch in "xX":
                    notes.append({"time": round(t0 + i * bar_ms / len(row)), "pad": pad})
```

with

```python
            for i, ch in enumerate(row):
                note = {"time": round(t0 + i * bar_ms / len(row)), "pad": pad}
                if ch in "xX":
                    notes.append(note)
                elif ch in ART_LETTERS:
                    if ART_LETTERS[ch] not in ARTS[pad]:
                        sys.exit(f"bar {b + 1}: {pad} can't be {ART_LETTERS[ch]} ({ch!r}); use x or one of {sorted(ARTS[pad])}")
                    notes.append({**note, "art": ART_LETTERS[ch]})
```

Update the module docstring's usage lines to:

```
  drumsheet.py build <sheet.json> <song.json>      grid transcription -> chart (protocol.md "Song file")
  drumsheet.py sync  <song.json> [--no-warp]       find youtube.startMs (and follow the record's tempo) from the audio
  drumsheet.py pages <id> <image>... [--data DIR]  save the sheet pages for the editor: DIR/sheets/<id>/page-N.png
  drumsheet.py lines <id> [--data DIR]             check DIR/sheets/<id>/lines.json against the pages
  drumsheet.py selftest
```

- [ ] **Step 4: Add `pages` and `lines`** (a new section before `# ---------- selftest ----------`)

```python
# ---------- sheet pages for the editor ----------

def save_pages(sheet_id, images, data):
    """Copies the sheet images to data/sheets/<id>/page-N.png (macOS sips converts any image to PNG)."""
    out = os.path.join(data, "sheets", sheet_id)
    os.makedirs(out, exist_ok=True)
    for n, img in enumerate(images, 1):
        dst = os.path.join(out, f"page-{n}.png")
        subprocess.run(["sips", "-s", "format", "png", img, "--out", dst], check=True, capture_output=True)
        print(f"wrote {dst}")


def check_lines(lines, pages):
    """Problems in a lines.json list (empty = fine): fields, pages that exist, bars in order with none missing."""
    problems, want = [], None
    for i, l in enumerate(lines):
        if not all(isinstance(l.get(k), int) for k in ("page", "x", "y", "w", "h", "firstBar", "lastBar")):
            problems.append(f"line {i + 1}: page, x, y, w, h, firstBar, lastBar must all be whole numbers")
            continue
        if l["page"] not in pages:
            problems.append(f"line {i + 1}: there is no page-{l['page']}.png")
        if l["w"] < 1 or l["h"] < 1 or l["firstBar"] > l["lastBar"]:
            problems.append(f"line {i + 1}: empty box or firstBar after lastBar")
        if want is not None and l["firstBar"] != want:
            problems.append(f"line {i + 1}: starts at bar {l['firstBar']}, expected {want}")
        want = l["lastBar"] + 1
    return problems


def lines_cmd(sheet_id, data):
    d = os.path.join(data, "sheets", sheet_id)
    lines = json.load(open(os.path.join(d, "lines.json")))
    pages = {int(m[1]) for f in os.listdir(d) if (m := re.fullmatch(r"page-(\d+)\.png", f))}
    problems = check_lines(lines, pages)
    for p in problems:
        print(p)
    if problems:
        sys.exit(1)
    print(f"lines.json ok: {len(lines)} lines, bars {lines[0]['firstBar']}–{lines[-1]['lastBar']}, pages {sorted(pages)}")
```

Replace the `if __name__ == "__main__":` block with:

```python
if __name__ == "__main__":
    a = sys.argv[1:]
    data = "data"
    if "--data" in a:
        i = a.index("--data")
        data, a = a[i + 1], a[:i] + a[i + 2:]
    if a[:1] == ["build"] and len(a) == 3:
        out = build(json.load(open(a[1])))
        json.dump(out, open(a[2], "w"), indent=1)
        print(f"wrote {a[2]}: {len(out['notes'])} notes, ends {out['notes'][-1]['time'] / 1000:.1f} s")
    elif a[:1] == ["sync"] and len(a) in (2, 3):
        sync(a[1], "--no-warp" not in a)
    elif a[:1] == ["pages"] and len(a) >= 3:
        save_pages(a[1], a[2:], data)
    elif a[:1] == ["lines"] and len(a) == 2:
        lines_cmd(a[1], data)
    elif a == ["selftest"]:
        selftest()
    else:
        sys.exit(__doc__)
```

- [ ] **Step 5: Run the selftest**

Run: `python3 .claude/skills/drum-sheet/drumsheet.py selftest`
Expected: `selftest ok`

- [ ] **Step 6: Update `SKILL.md`**

1. In the command block under "Tools", add two lines after the `sync` line:

```bash
python3 $S pages <id> page1.png page2.png                    # sheet images → data/sheets/<id>/page-N.png (for the editor)
python3 $S lines <id>                                         # check data/sheets/<id>/lines.json
```

2. In "Where files go", add: `- Sheet for the editor: data/sheets/<id>/page-N.png and lines.json (protocol.md "Original sheet").`

3. In the notation table section, replace the line `Text like "tight hi hat" / "open hi hat" confirms the hi-hat reading. Stickings (L R), lyrics, accents and dynamics don't matter.` with:

```markdown
Text like "tight hi hat" / "open hi hat" confirms the hi-hat reading. Stickings (L R), lyrics and dynamics don't matter. Articulations do: write them as letters in the row (next section).
```

and change the table rows for `⊗` and `x below the staff` to name the articulation: `| `⊗` (circled x), or `o` above an x | `hh`, open (`o`) |` and `| `x` below the staff | `hh`, foot (`p`) |`.

4. In "2. Write the transcription", replace the bullet starting `- Each pad row is one bar split into equal steps:` with:

```markdown
- Each pad row is one bar split into equal steps: `x` = hit, `.` (or anything else) = rest. 8 chars = 8ths, 16 = 16ths, 12 = 8th triplets; rows of one bar may differ in length. Spaces and `|` are ignored (`"x... x... x... x..."`).
- A letter instead of `x` is a hit with an articulation (shown in the game, not judged): `o` open, `h` half-open, `p` foot (hh) · `g` ghost (note in brackets), `r` rim, `c` cross-stick, `f` flam (snare) · `b` bell (ride) · `k` choke (crash) · `a` accent (`>`, any pad). `build` stops on a letter the pad can't have.
```

5. Add a section before "## 3. Build and sync":

```markdown
## 2b. Save the sheet for the editor

The editor shows the original sheet above the song, scrolled to the line with the bar being edited.

1. `python3 $S pages <id> <image>…` with the sheet images in page order.
2. Write `data/sheets/<id>/lines.json`: one entry per staff line, top to bottom, page by page, using the line boxes you cropped in step 1 (pixels of the original image, not of the 2× crop): `{"page": 1, "x": 0, "y": 412, "w": 1920, "h": 105, "firstBar": 17, "lastBar": 20}`. Bars are the sheet's own numbers (bar 1 = the sheet's first bar; the game's count-in bar has no number). Include the bar numbers printed above the line, the clef and a little margin in the box.
3. `python3 $S lines <id>`: fix anything it reports (a missing bar usually means a miscounted line).
```

6. Change the "Real songs are copyrighted" bullet to also name the sheet folder: `- Real songs are copyrighted: never put the sheet images, transcription or chart in the repo, `web/` or GitHub Pages.`

- [ ] **Step 7: Fix the spec's bar numbering sentence**

In `docs/superpowers/specs/2026-12-18-song-editor-design.md`, section "Original sheet", replace `` `firstBar` / `lastBar` use the song's bar numbers (count-in bar included), so the editor finds the line for a bar directly. `` with `` `firstBar` / `lastBar` are the sheet's own bar numbers, which are the song's (bar 1 = the first bar after the count-in), so the editor finds the line for a bar directly. ``

- [ ] **Step 8: Commit**

```bash
git add .claude/skills/drum-sheet/drumsheet.py .claude/skills/drum-sheet/SKILL.md docs/superpowers/specs/2026-12-18-song-editor-design.md
git commit -m "Drum-sheet skill: keep articulations, save the sheet pages and line map for the editor"
```

---

### Task 3: Sheet line maths (`sheetstrip.ts`, pure part)

**Files:**
- Create: `web/src/sheetstrip.ts`
- Create: `web/src/sheetstrip.test.ts`

**Interfaces:**
- Produces: `type SheetLine = { page: number; x: number; y: number; w: number; h: number; firstBar: number; lastBar: number }`, `parseLines(raw: unknown): SheetLine[]`, `lineForBar(lines: SheetLine[], bar: number): SheetLine | undefined`, `pagesOf(lines: SheetLine[]): number[]`, `fitLine(line: { x: number; y: number; w: number; h: number }, width: number, zoom: number, pan: { x: number; y: number }): { scale: number; x: number; y: number; height: number }`, `sheetPath(id: string, file: string): string`, `MAX_STRIP_H = 220`.

- [ ] **Step 1: Write the failing tests** (`web/src/sheetstrip.test.ts`)

```ts
import { describe, expect, it } from 'vitest'
import { fitLine, lineForBar, pagesOf, parseLines, sheetPath, type SheetLine } from './sheetstrip'

const line = (page: number, y: number, firstBar: number, lastBar: number): SheetLine => ({ page, x: 0, y, w: 1000, h: 100, firstBar, lastBar })

describe('parseLines', () => {
  it('keeps well-formed lines and drops the rest', () => {
    const ok = line(1, 10, 1, 4)
    expect(parseLines([ok, { ...ok, page: 0 }, { ...ok, w: 0 }, { ...ok, lastBar: 0 }, { ...ok, y: 1.5 }, null, 'x'])).toEqual([ok])
  })
  it('is empty for anything but an array', () => {
    expect(parseLines(undefined)).toEqual([])
    expect(parseLines({ page: 1 })).toEqual([])
  })
})

describe('lineForBar / pagesOf', () => {
  const lines = [line(1, 10, 1, 4), line(1, 200, 5, 8), line(2, 10, 9, 12)]
  it('finds the line holding a bar', () => {
    expect(lineForBar(lines, 1)).toBe(lines[0])
    expect(lineForBar(lines, 8)).toBe(lines[1])
    expect(lineForBar(lines, 9)).toBe(lines[2])
    expect(lineForBar(lines, 13)).toBeUndefined()
  })
  it('lists each page once, in order', () => {
    expect(pagesOf([lines[2], ...lines])).toEqual([1, 2])
  })
})

describe('fitLine', () => {
  it('scales the line box to the strip width and moves it to the top left', () => {
    expect(fitLine({ x: 100, y: 400, w: 1000, h: 100 }, 500, 1, { x: 0, y: 0 })).toEqual({ scale: 0.5, x: -50, y: -200, height: 50 })
  })
  it('zooms and pans on top of that, keeping the strip height', () => {
    expect(fitLine({ x: 100, y: 400, w: 1000, h: 100 }, 500, 2, { x: 10, y: -5 })).toEqual({ scale: 1, x: -90, y: -405, height: 50 })
  })
})

it('sheetPath escapes the song id', () => {
  expect(sheetPath('a b', 'page-1.png')).toBe('sheets/a%20b/page-1.png')
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd web && npx vitest run src/sheetstrip.test.ts`
Expected: FAIL, cannot find module `./sheetstrip`.

- [ ] **Step 3: Implement** (`web/src/sheetstrip.ts`)

```ts
// The original drum sheet above the song in the editor: pages from the Mac (`sheets/<id>/`, protocol.md "Original sheet")
// and an optional line map, so the strip shows the staff line with the bar being edited.

/** A staff line on a sheet page: its box in page pixels and the sheet's bar numbers on it. */
export type SheetLine = { page: number; x: number; y: number; w: number; h: number; firstBar: number; lastBar: number }

/** Tallest the strip gets, in CSS px. */
export const MAX_STRIP_H = 220

const whole = (v: unknown, min: number) => typeof v === 'number' && Number.isInteger(v) && v >= min

/** The well-formed entries of a `lines.json`. */
export function parseLines(raw: unknown): SheetLine[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((l): l is SheetLine => {
    if (!l || typeof l !== 'object') return false
    const o = l as Record<string, unknown>
    return (
      whole(o.page, 1) && whole(o.x, 0) && whole(o.y, 0) && whole(o.w, 1) && whole(o.h, 1) && whole(o.firstBar, 1) && whole(o.lastBar, Number(o.firstBar))
    )
  })
}

export const lineForBar = (lines: SheetLine[], bar: number) => lines.find((l) => bar >= l.firstBar && bar <= l.lastBar)

export const pagesOf = (lines: SheetLine[]) => [...new Set(lines.map((l) => l.page))].sort((a, b) => a - b)

/** Transform that shows `line` across a strip `width` px wide (then `zoom` and `pan` on top), and the strip height. */
export function fitLine(line: { x: number; y: number; w: number; h: number }, width: number, zoom: number, pan: { x: number; y: number }) {
  const fit = width / line.w
  const scale = fit * zoom
  return { scale, x: -line.x * scale + pan.x, y: -line.y * scale + pan.y, height: Math.round(line.h * fit) }
}

/** API path (under `/api/`) of a file in a song's sheet folder. */
export const sheetPath = (id: string, file: string) => `sheets/${encodeURIComponent(id)}/${file}`
```

- [ ] **Step 4: Run the tests**

Run: `cd web && npx vitest run src/sheetstrip.test.ts && npx tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add web/src/sheetstrip.ts web/src/sheetstrip.test.ts
git commit -m "Sheet strip: line map parsing and fitting a staff line to the strip"
```

---

### Task 4: The original sheet strip in the editor

**Files:**
- Modify: `web/src/sheetstrip.ts` (add the `SheetStrip` class and `toPng`)
- Modify: `web/src/api.ts` (add `putBlob`)
- Modify: `web/src/screens/editor.ts`
- Modify: `web/src/style.css` (after the `.editor-pop` rules)
- Modify: `docs/superpowers/specs/2026-12-18-song-editor-design.md` (section "Screen")

**Interfaces:**
- Consumes: Task 3's `parseLines`, `lineForBar`, `pagesOf`, `fitLine`, `sheetPath`, `MAX_STRIP_H`; Task 1's endpoints; `getJson` from `api.ts`.
- Produces: `putBlob(path: string, body: Blob): Promise<boolean>` in `api.ts`; `toPng(file: Blob): Promise<Blob>` and `class SheetStrip { constructor(host: HTMLElement, songId: string); load(): Promise<void>; follow(bar: number): void; layout(): void; destroy(): void }` in `sheetstrip.ts`.

There is no unit test for the DOM class (the maths is tested in Task 3); the controller checks it in the browser.

- [ ] **Step 1: `putBlob` in `api.ts`** (after `saveJson`)

```ts
/** PUT of raw bytes (an image); true if the Mac saved it. */
export async function putBlob(path: string, body: Blob) {
  if (!hasBackend()) return false
  try {
    const res = await fetch(`./api/${path}`, { method: 'PUT', headers: { 'content-type': body.type || 'application/octet-stream' }, body })
    return res.ok
  } catch {
    return false
  }
}
```

- [ ] **Step 2: The `SheetStrip` class** (append to `web/src/sheetstrip.ts`; add `import { getJson, putBlob } from './api'` at the top)

```ts
/** Any image the browser can open, as PNG (the sheet folder stores pages as page-N.png). */
export async function toPng(file: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bmp.width
  canvas.height = bmp.height
  canvas.getContext('2d')!.drawImage(bmp, 0, 0)
  bmp.close()
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('PNG encoding failed'))), 'image/png'))
}

const FREE_H = 200 // strip height without a line map
const MAX_PAGES = 30

/** The strip: shows the line holding the current bar (with a line map) or the pages to pan freely; drag to pan, pinch or ⌘-scroll to zoom. */
export class SheetStrip {
  private readonly view: HTMLElement
  private readonly inner: HTMLElement
  private lines: SheetLine[] = []
  private imgs: HTMLImageElement[] = []
  private tops = new Map<number, number>() // page → y of its top inside `inner`
  private line: SheetLine | undefined
  private zoom = 1
  private pan = { x: 0, y: 0 }
  private t = { scale: 1, x: 0, y: 0 }
  private collapsed = false
  private gone = false
  private readonly pointers = new Map<number, { x: number; y: number }>()
  private readonly host: HTMLElement
  private readonly id: string

  constructor(host: HTMLElement, songId: string) {
    this.host = host
    this.id = songId
    host.innerHTML = `
      <div class="strip-bar"><span>Original sheet</span>
        <label class="btn btn-quiet strip-add">Add sheet image<input type="file" accept="image/*" multiple hidden></label>
        <button class="btn btn-quiet" data-strip="toggle">Hide</button></div>
      <div class="strip-view"><div class="strip-pages"></div><p class="strip-empty" hidden>No sheet for this song yet. Add the sheet images to compare bar by bar.</p></div>`
    this.view = host.querySelector('.strip-view')!
    this.inner = host.querySelector('.strip-pages')!
    host.querySelector('[data-strip="toggle"]')!.addEventListener('click', () => this.toggle())
    host.querySelector<HTMLInputElement>('input[type=file]')!.addEventListener('change', (e) => void this.add(e.target as HTMLInputElement))
    this.view.addEventListener('pointerdown', this.down)
    this.view.addEventListener('pointermove', this.move)
    this.view.addEventListener('pointerup', this.up)
    this.view.addEventListener('pointercancel', this.up)
    this.view.addEventListener('wheel', this.wheel, { passive: false })
  }

  /** Loads the line map and the page images from the Mac. */
  async load() {
    this.lines = parseLines(await getJson(sheetPath(this.id, 'lines.json')))
    const pages = this.lines.length ? pagesOf(this.lines) : Array.from({ length: MAX_PAGES }, (_, i) => i + 1)
    const imgs: HTMLImageElement[] = []
    for (const page of pages) {
      const img = await loadImage(`./api/${sheetPath(this.id, `page-${page}.png`)}?v=${Date.now()}`)
      if (this.gone) return
      if (!img) {
        if (this.lines.length) continue // a page the map names is missing: show the others
        break // pages are numbered from 1: the first missing one ends the list
      }
      img.dataset.page = String(page)
      imgs.push(img)
    }
    this.imgs = imgs
    this.inner.replaceChildren(...imgs)
    let top = 0
    this.tops.clear()
    for (const img of imgs) {
      this.tops.set(Number(img.dataset.page), top)
      top += img.naturalHeight
    }
    this.host.querySelector<HTMLElement>('.strip-add')!.hidden = this.lines.length > 0
    this.host.querySelector<HTMLElement>('.strip-empty')!.hidden = imgs.length > 0
    this.line = undefined
    this.layout()
  }

  /** Shows the line holding `bar` (keeps the current one when no line has it). A new line resets pan and zoom. */
  follow(bar: number) {
    const l = lineForBar(this.lines, bar)
    if (!l || l === this.line) return
    this.line = l
    this.zoom = 1
    this.pan = { x: 0, y: 0 }
    this.layout()
  }

  layout() {
    this.view.hidden = this.collapsed
    if (this.collapsed) return
    if (!this.imgs.length) {
      this.view.style.height = ''
      return
    }
    this.t = this.place()
    this.inner.style.transform = `translate(${this.t.x}px, ${this.t.y}px) scale(${this.t.scale})`
  }

  destroy() {
    this.gone = true
    this.host.replaceChildren()
  }

  /** Where the pages go for the current line (or free mode), with zoom and pan; also sets the strip height. */
  private place() {
    const width = this.view.clientWidth || 1
    const line = this.line ?? (this.lines.length ? this.lines[0] : undefined)
    if (line && this.tops.has(line.page)) {
      const f = fitLine({ ...line, y: this.tops.get(line.page)! + line.y }, width, this.zoom, this.pan)
      this.view.style.height = `${Math.min(MAX_STRIP_H, f.height)}px`
      return { scale: f.scale, x: f.x, y: f.y }
    }
    const widest = Math.max(...this.imgs.map((i) => i.naturalWidth))
    this.view.style.height = `${FREE_H}px`
    const scale = (width / widest) * this.zoom
    return { scale, x: this.pan.x, y: this.pan.y }
  }

  /** Zooms by `k` around the strip point (mx, my), keeping what is under it in place. */
  private zoomAt(mx: number, my: number, k: number) {
    const px = (mx - this.t.x) / this.t.scale
    const py = (my - this.t.y) / this.t.scale
    this.zoom = Math.max(0.5, Math.min(5, this.zoom * k))
    this.pan = { x: 0, y: 0 }
    const base = this.place()
    this.pan = { x: mx - px * base.scale - base.x, y: my - py * base.scale - base.y }
    this.layout()
  }

  private toggle() {
    this.collapsed = !this.collapsed
    this.host.querySelector('[data-strip="toggle"]')!.textContent = this.collapsed ? 'Show' : 'Hide'
    this.layout()
  }

  private async add(input: HTMLInputElement) {
    const files = [...(input.files ?? [])]
    input.value = ''
    let next = this.imgs.length + 1
    for (const f of files) {
      const ok = await toPng(f).then((png) => putBlob(sheetPath(this.id, `page-${next}.png`), png)).catch(() => false)
      if (!ok) return alert(`The Mac couldn't save ${f.name}. Images up to 10 MB work; check that the Mac app is running.`)
      next++
    }
    if (!this.gone) await this.load()
  }

  private readonly down = (e: PointerEvent) => {
    this.view.setPointerCapture(e.pointerId)
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }

  private readonly move = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId)
    if (!p) return
    const box = this.view.getBoundingClientRect()
    if (this.pointers.size === 1) {
      this.pan = { x: this.pan.x + e.clientX - p.x, y: this.pan.y + e.clientY - p.y }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      return this.layout()
    }
    const [a, b] = [...this.pointers.values()]
    const before = Math.hypot(a.x - b.x, a.y - b.y)
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const [c, d] = [...this.pointers.values()]
    const after = Math.hypot(c.x - d.x, c.y - d.y)
    if (before > 0) this.zoomAt((c.x + d.x) / 2 - box.left, (c.y + d.y) / 2 - box.top, after / before)
  }

  private readonly up = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId)
  }

  private readonly wheel = (e: WheelEvent) => {
    e.preventDefault()
    const box = this.view.getBoundingClientRect()
    if (e.ctrlKey || e.metaKey) return this.zoomAt(e.clientX - box.left, e.clientY - box.top, Math.exp(-e.deltaY / 200)) // trackpad pinch sends ctrl+wheel
    this.pan = { x: this.pan.x - e.deltaX, y: this.pan.y - e.deltaY }
    this.layout()
  }
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement | undefined>((done) => {
    const img = new Image()
    img.draggable = false
    img.onload = () => done(img)
    img.onerror = () => done(undefined)
    img.src = src
  })
}
```

- [ ] **Step 3: Wire it into the editor** (`web/src/screens/editor.ts`)

1. Import: `import { SheetStrip } from '../sheetstrip'`.
2. In the screen markup, add `<section class="editor-strip" aria-label="Original sheet"></section>` between `</header>` and `<div class="highway"></div>`.
3. After `const video = …` (the `VideoMusic` line), add:

```ts
  const strip = new SheetStrip($('.editor-strip'), chart.id)
  void strip.load().then(() => !gone && strip.follow(current))
```

4. At the end of `showStatus()`, add `strip.follow(current)`.
5. Change `const onResize = () => (sheet?.refresh(), showPop())` to `const onResize = () => (sheet?.refresh(), strip.layout(), showPop())`.
6. In the cleanup function, after `sheet?.destroy()`, add `strip.destroy()`.

- [ ] **Step 4: CSS** (`web/src/style.css`, after `.editor-pop[hidden] { display: none; }`)

```css
.editor-strip { flex: none; display: flex; flex-direction: column; gap: 6px; }
.strip-bar { display: flex; align-items: center; gap: 8px; color: var(--soft); font-size: 13px; }
.strip-bar span { flex: 1; }
.strip-bar .btn { min-height: 36px; }
.strip-add[hidden] { display: none; }
.strip-view { position: relative; overflow: hidden; border-radius: 10px; background: #fff; touch-action: none; cursor: grab; }
.strip-view[hidden] { display: none; }
.strip-pages { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.strip-pages img { display: block; max-width: none; user-select: none; -webkit-user-drag: none; pointer-events: none; }
.strip-empty { margin: 0; padding: 16px; color: #555; }
.strip-empty[hidden] { display: none; }
```

- [ ] **Step 5: Spec: the header has no Details button**

In `docs/superpowers/specs/2026-12-18-song-editor-design.md`, section "Screen", item 1, change `**Header:** back, title, "Bars 17–20 · 3 changes", Undo, Details, Save.` to `**Header:** back, title, "Bar 17 · 3 changes", Undo, Redo, Save.`

- [ ] **Step 6: Check types, tests and build**

Run: `cd web && npx tsc --noEmit && npx vitest run && npm run build`
Expected: no type errors, all tests pass, build succeeds. (Skip a browser check: the controller does it.)

- [ ] **Step 7: Commit**

```bash
git add web/src/sheetstrip.ts web/src/api.ts web/src/screens/editor.ts web/src/style.css docs/superpowers/specs/2026-12-18-song-editor-design.md
git commit -m "Editor: original sheet strip above the song, following the current bar"
```

---

### Task 5: `recordBar` (pure)

**Files:**
- Modify: `web/src/edit.ts` (append)
- Test: `web/src/edit.test.ts` (append a `describe`)

**Interfaces:**
- Produces: `type Hit = { time: number; pad: Pad }`, `recordBar(c: Chart, start: number, end: number, hits: Hit[], step: number): Chart`.

- [ ] **Step 1: Write the failing tests** (append to `web/src/edit.test.ts`; add `recordBar` to its import from `./edit`, and import `type Chart` from `./chart` if the file doesn't already)

```ts
describe('recordBar', () => {
  // 120 bpm: beat 500 ms, a 16th 125 ms; bar 2000–4000
  const c: Chart = {
    id: 'r', title: 'R', genre: 'x', bpm: 120,
    notes: [
      { time: 1875, pad: 'hh' },
      { time: 2000, pad: 'kick' },
      { time: 2500, pad: 'snare', art: 'ghost' },
      { time: 4000, pad: 'crash' },
    ],
  }

  it('replaces the bar with the hits snapped to the grid, leaving other bars alone', () => {
    const out = recordBar(c, 2000, 4000, [{ time: 2010, pad: 'kick' }, { time: 2990, pad: 'snare' }, { time: 3240, pad: 'hh' }], 125)
    expect(out.notes).toEqual([
      { time: 1875, pad: 'hh' },
      { time: 2000, pad: 'kick' },
      { time: 3000, pad: 'snare' },
      { time: 3250, pad: 'hh' },
      { time: 4000, pad: 'crash' },
    ])
  })

  it('counts a hit just before the bar as its first slot and drops one that snaps to the next bar', () => {
    const out = recordBar(c, 2000, 4000, [{ time: 1950, pad: 'kick' }, { time: 3960, pad: 'snare' }, { time: 1500, pad: 't1' }], 125)
    expect(out.notes.filter((n) => n.time >= 2000 && n.time < 4000)).toEqual([{ time: 2000, pad: 'kick' }])
    expect(out.notes).toContainEqual({ time: 1875, pad: 'hh' })
    expect(out.notes).not.toContainEqual({ time: 4000, pad: 'snare' })
  })

  it('merges two hits on one slot and pad', () => {
    const out = recordBar(c, 2000, 4000, [{ time: 2490, pad: 'snare' }, { time: 2520, pad: 'snare' }], 125)
    expect(out.notes.filter((n) => n.pad === 'snare')).toEqual([{ time: 2500, pad: 'snare' }])
  })

  it('snaps to triplets', () => {
    const out = recordBar(c, 2000, 4000, [{ time: 2170, pad: 'hh' }], 500 / 3)
    expect(out.notes).toContainEqual({ time: 2167, pad: 'hh' })
  })

  it('empties the bar when nothing was played', () => {
    expect(recordBar(c, 2000, 4000, [], 125).notes).toEqual([{ time: 1875, pad: 'hh' }, { time: 4000, pad: 'crash' }])
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd web && npx vitest run src/edit.test.ts`
Expected: FAIL, `recordBar` is not exported.

- [ ] **Step 3: Implement** (append to `web/src/edit.ts`)

```ts
export type Hit = { time: number; pad: Pad }

/** Replaces the notes in [start, end) with `hits` snapped to the grid (`step` ms per slot). A hit that snaps before
 *  the bar's first slot or onto `end` (the next bar) is dropped. Articulations are not recorded. */
export function recordBar(c: Chart, start: number, end: number, hits: Hit[], step: number): Chart {
  const recorded = new Map<string, Note>()
  for (const h of hits) {
    const k = Math.round((h.time - start) / step)
    const exact = start + k * step
    if (k < 0 || exact >= end - 0.5) continue
    const time = Math.round(exact)
    recorded.set(`${time}|${h.pad}`, { time, pad: h.pad })
  }
  const kept = c.notes.filter((n) => n.time < start || n.time >= end)
  return { ...c, notes: [...kept, ...recorded.values()].sort((a, b) => a.time - b.time) }
}
```

If `Note` isn't imported in `edit.ts` yet, it is: the existing import line is `import { ARTS, barAt, type Art, type Chart, type Note, type Pad } from './chart'`.

- [ ] **Step 4: Run the tests**

Run: `cd web && npx vitest run src/edit.test.ts && npx tsc --noEmit`
Expected: PASS.

Note on the first test's sort: two notes on one time keep the order they had (`Array.prototype.sort` is stable): kept notes first, then recorded ones in hit order. The expected arrays above have no two notes on one time, so order is by time only.

- [ ] **Step 5: Commit**

```bash
git add web/src/edit.ts web/src/edit.test.ts
git commit -m "Editor: recordBar replaces a bar with recorded hits snapped to the grid"
```

---

### Task 6: Record bar in the editor

**Files:**
- Modify: `web/src/screens/editor.ts`
- Modify: `web/src/style.css` (after the strip rules from Task 4)
- Modify: `docs/superpowers/specs/2026-12-18-song-editor-design.md` (section "Play, loop, record", one sentence)

**Interfaces:**
- Consumes: Task 5's `recordBar`, `type Hit`; `bindPads`, `offsetMs` from `../stage` (`bindPads(screen, { onHit(pad, perfMs), active(): boolean, onEscape(), onMac?(connected) })` returns an unbind function; it listens to `[data-pad]` pointerdown inside `screen`, the A S D F J K L Space keys while `active()`, Escape, and kit hits from the Mac); the existing `play(fromBar, loopIt)`, `stop()`, `showTools()`, `apply()`, `loop`, `clock`, `grid`, `beat`, `current`.
- Produces: nothing other tasks use.

Behaviour:
- **Record bar** button (toolbar, after Loop bar) and the **R** key (when no note is selected and Shift is up; with a note selected R stays "rim").
- Starting: stops any playback, then plays the current bar looped with the count-in bar before each pass (Loop bar's code). A row of pad buttons shows under the toolbar; the hint line says how to play.
- Hits (kit, pad buttons, keys) go into the current pass at `clock.at(perf) - offsetMs() * clock.rate`.
- Each time the loop wraps, the pass that just ended becomes "the last full pass". After 4 passes, or on Stop / Esc / Play / Loop, recording ends: if there is a full pass, `apply(recordBar(…))` replaces the bar (one undo step); otherwise nothing changes.
- While recording, the editor's own keys are off (Space is the kick there), except ⌘Z/⌘S which stay as they are.

- [ ] **Step 1: Imports and markup**

1. Change the `../edit` import to also bring `recordBar` and `type Hit`.
2. Change `import { metronomeOn, musicStartMs, visualMs } from '../stage'` to `import { bindPads, metronomeOn, musicStartMs, offsetMs, visualMs } from '../stage'`.
3. In the toolbar markup, after the Loop bar button, add `<button class="btn" data-act="record" title="Record this bar (R)"></button>`.
4. After the `.editor-tools` div (before the `.editor-pop` div), add:

```ts
      <div class="editor-pads" hidden>${PADS.map((p) => `<button class="btn" data-pad="${p}">${PAD_NAME[p]}</button>`).join('')}</div>
```

5. Give the hint span an id: `<span class="editor-hint" id="hint">Click to add · double-click to remove · click a note for pad and articulation</span>`, and add a constant next to `GRIDS`: `const HINT = 'Click to add · double-click to remove · click a note for pad and articulation'` (use it in the markup too: `${HINT}`).

- [ ] **Step 2: Recording state and functions** (after `function stop() { … }`)

```ts
  /** Record bar: the pass being played, the last full one, passes done. */
  let rec: { pass: Hit[]; full?: Hit[]; passes: number } | undefined
  let mac = false
  const PASSES = 4

  function record() {
    if (clock.running) stop()
    rec = { pass: [], passes: 0 }
    play(current, true)
    showTools()
  }

  /** The loop wrapped: the pass that ended is the last full one. True when recording ended. */
  function endPass() {
    if (!rec) return false
    rec.full = rec.pass
    rec.pass = []
    rec.passes++
    if (rec.passes >= PASSES) return finishRecord(), true
    showTools()
    return false
  }

  function finishRecord() {
    const take = rec?.full
    rec = undefined
    stop()
    if (take) apply(recordBar(hist.now, barStart(hist.now, current), barStart(hist.now, current + 1), take, beat / grid))
  }

  const unbindPads = bindPads(screen, {
    onHit: (pad, perf) => {
      if (rec && clock.running) rec.pass.push({ pad, time: clock.at(perf) - offsetMs() * clock.rate })
    },
    active: () => !!rec,
    onEscape: () => rec && finishRecord(),
    onMac: (connected) => ((mac = connected), showTools()),
  })
```

- [ ] **Step 3: `showTools()` shows the recording state** (replace the function)

```ts
  function showTools() {
    $('[data-act="play"]').textContent = clock.running && !loop ? 'Stop' : 'Play from here'
    $('[data-act="loop"]').textContent = clock.running && loop && !rec ? 'Stop loop' : 'Loop bar'
    $('[data-act="record"]').textContent = rec ? `Stop · pass ${Math.min(rec.passes + 1, PASSES)} of ${PASSES}` : 'Record bar'
    $('.editor-pads').hidden = !rec
    $('#hint').textContent = !rec
      ? HINT
      : `${mac ? 'Play the bar on the kit' : 'Tap the pads or use the keys (A S D F J K L Space)'} · Stop keeps the last full pass`
  }
```

(`rec`, `mac` and `PASSES` are declared after `showTools` in the file but before any call runs, so this is fine at runtime; if TypeScript reports "used before declaration", move the three declarations above `function play`.)

- [ ] **Step 4: The loop wrap ends a pass** (in `frame()`)

Replace

```ts
    if (loop && t >= loop[1]) return clock.startFrom(loop[0] - barMsOf(hist.now)) // one bar of count-in every pass
```

with

```ts
    if (loop && t >= loop[1]) {
      if (endPass()) return
      return clock.startFrom(loop[0] - barMsOf(hist.now)) // one bar of count-in every pass
    }
```

- [ ] **Step 5: Buttons and keys**

In the screen click handler, before `if (act === 'play')`, add:

```ts
    if (act === 'record') return rec ? finishRecord() : record()
    if (rec && (act === 'play' || act === 'loop')) return finishRecord()
```

In `onKey`, right after `if (cmd || e.altKey) return`, add:

```ts
    if (rec) return // the keys play pads while recording (bindPads); Esc stops
```

and after the `if (k === 'l' && !e.shiftKey) …` line add:

```ts
    if (k === 'r' && !e.shiftKey && !selectedNote()) return e.repeat ? undefined : record()
```

- [ ] **Step 6: Cleanup**

In the returned cleanup function, add `rec = undefined` before `cancelAnimationFrame(raf)` and `unbindPads()` after `removeEventListener('keydown', onKey)`.

- [ ] **Step 7: CSS** (`web/src/style.css`, after the strip rules)

```css
.editor-pads { display: flex; gap: 8px; flex-wrap: wrap; flex: none; }
.editor-pads[hidden] { display: none; }
.editor-pads .btn { flex: 1; min-width: 72px; min-height: 56px; touch-action: manipulation; }
```

- [ ] **Step 8: Spec sentence**

In `docs/superpowers/specs/2026-12-18-song-editor-design.md`, "Play, loop, record", "Record bar" bullet: replace `hits from the kit (Mac connected) or on-screen pads replace` with `hits from the kit (Mac connected), the pad buttons that show while recording or the keyboard pads replace`.

- [ ] **Step 9: Check types, tests and build**

Run: `cd web && npx tsc --noEmit && npx vitest run && npm run build`
Expected: no type errors, all tests pass, build succeeds. (Skip a browser check: the controller does it.)

- [ ] **Step 10: Commit**

```bash
git add web/src/screens/editor.ts web/src/style.css docs/superpowers/specs/2026-12-18-song-editor-design.md
git commit -m "Editor: Record bar from the kit or pads, keeping the last full pass"
```

---

### Task 7: Final checks (controller)

- [ ] `dotnet test DrumHero.slnx`, `cd web && npx vitest run && npm run build`, `python3 .claude/skills/drum-sheet/drumsheet.py selftest`: all pass.
- [ ] Browser (iPad width, Mac app restarted so the new endpoints exist), on a throwaway copy of a song:
  - Strip empty state shows "Add sheet image"; adding two images stores `page-1.png`, `page-2.png` and shows them; drag pans, ⌘-scroll zooms, Hide/Show works.
  - With a hand-written `lines.json`, the strip shows the line with the current bar and changes line on ←/→.
  - Record bar with on-screen pads: count-in, pass counter, Stop keeps the last full pass, notes snapped; undo reverts it in one step; R with a selected note still sets rim.
- [ ] `CLAUDE.md` "Songs": extend the editor line with `the original sheet shows above (drum-sheet skill saves it, or Add sheet image); Record bar records from the kit.`
