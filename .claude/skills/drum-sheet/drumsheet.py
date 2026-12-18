#!/usr/bin/env python3
"""Drum sheet transcription -> Drum Hero chart, and lining the chart up with a YouTube video.

  drumsheet.py build <sheet.json> <song.json>      grid transcription -> chart (protocol.md "Song file")
  drumsheet.py sync  <song.json> [--no-warp]       find youtube.startMs (and follow the record's tempo) from the audio
  drumsheet.py pages <id> <image>... [--data DIR]  save the sheet pages for the editor: DIR/sheets/<id>/page-N.png
  drumsheet.py lines <id> [--data DIR]             check DIR/sheets/<id>/lines.json against the pages
  drumsheet.py selftest

Stdlib only; sync needs yt-dlp and ffmpeg on PATH.
"""
import glob, json, math, os, re, subprocess, sys

PADS = {"kick", "snare", "hh", "t1", "t2", "t3", "crash", "ride"}
LEAD_IN_BARS = 1  # web/src/chart.ts: the first bar stays empty for the count-in
FRAME_MS = 10
SR = 11025

# Articulation letters in a transcription row (x = plain hit). Same names and per-pad rules as the game (web/src/chart.ts ARTS).
ART_LETTERS = {"o": "open", "h": "half", "p": "foot", "a": "accent", "g": "ghost", "r": "rim", "c": "xstick",
               "f": "flam", "b": "bell", "k": "choke"}
ARTS = {"hh": {"open", "half", "foot", "accent"}, "snare": {"ghost", "accent", "rim", "xstick", "flam"},
        "ride": {"bell", "accent"}, "crash": {"choke", "accent"}, "kick": {"accent"}, "t1": {"accent"}, "t2": {"accent"},
        "t3": {"accent"}}


# ---------- build ----------

def expand_bars(sheet):
    """sheet["bars"] -> list of (bar dict, beats). Entries: "name", "name*N", or an inline {pad: row} dict."""
    pats, out = sheet.get("patterns", {}), []
    for i, e in enumerate(sheet["bars"]):
        if isinstance(e, dict):
            out.append(e)
            continue
        m = re.fullmatch(r"\s*([\w-]+)\s*(?:\*\s*(\d+))?\s*", str(e))
        if not m or m[1] not in pats:
            sys.exit(f"bars[{i}]: unknown pattern {e!r}")
        out += [pats[m[1]]] * int(m[2] or 1)
    return out


def build(sheet):
    bpm, beats = float(sheet["bpm"]), sheet.get("beats", 4)
    notes, t0 = [], LEAD_IN_BARS * beats * 60000 / bpm
    for b, bar in enumerate(expand_bars(sheet)):
        bar_beats = bar.get("_beats", beats)
        bar_ms = bar_beats * 60000 / bpm
        for pad, row in bar.items():
            if pad == "_beats":
                continue
            if pad not in PADS:
                sys.exit(f"bar {b + 1}: unknown pad {pad!r} (use {sorted(PADS)})")
            row = row.replace(" ", "").replace("|", "")
            for i, ch in enumerate(row):
                note = {"time": round(t0 + i * bar_ms / len(row)), "pad": pad}
                if ch in "xX":
                    notes.append(note)
                elif ch in ART_LETTERS:
                    if ART_LETTERS[ch] not in ARTS[pad]:
                        sys.exit(f"bar {b + 1}: {pad} can't be {ART_LETTERS[ch]} ({ch!r}); use x or one of {sorted(ARTS[pad])}")
                    notes.append({**note, "art": ART_LETTERS[ch]})
        t0 += bar_ms
    seen, uniq = set(), []
    for n in sorted(notes, key=lambda n: n["time"]):
        if (n["time"], n["pad"]) not in seen:
            seen.add((n["time"], n["pad"]))
            uniq.append(n)
    chart = {k: sheet[k] for k in ("id", "title", "genre") if k in sheet}
    chart["bpm"] = sheet["bpm"]
    if sheet.get("youtube"):
        chart["youtube"] = {"id": video_id(sheet["youtube"]), "startMs": 0}
    chart["notes"] = uniq
    return chart


def video_id(s):
    m = re.search(r"(?:v=|youtu\.be/|shorts/|embed/)([\w-]{11})", s) or re.fullmatch(r"([\w-]{11})", s)
    if not m:
        sys.exit(f"not a YouTube URL or id: {s!r}")
    return m[1]


# ---------- sync ----------

def envelopes(path):
    """Onset strength per 10 ms frame: (low band for kicks, full band for snare/crash), each z-scored."""
    def env(filt):
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), *filt, "-f", "s16le", "-"],
                             capture_output=True, check=True).stdout
        import array
        a = array.array("h", raw)
        n = SR * FRAME_MS // 1000
        loge = [math.log(1e-3 + sum(x * x for x in a[i:i + n]) / n) for i in range(0, len(a) - n, n)]
        o = [0.0] + [max(0.0, loge[i] - loge[i - 1]) for i in range(1, len(loge))]
        m = sum(o) / len(o)
        sd = math.sqrt(sum((x - m) ** 2 for x in o) / len(o)) or 1
        return [(x - m) / sd for x in o]
    return env(["-af", "lowpass=f=150"]), env([])


def fit(chart, low, full, lo_ms=None, hi_ms=None):
    """Best (k, c) so the chart time t sounds at video ms k*t + c. Returns k, c, score."""
    drums = [(n["time"], n["pad"]) for n in chart["notes"] if n["pad"] in ("kick", "snare", "crash")]
    if not drums:
        sys.exit("no kick/snare/crash notes to line up")
    nf = len(full)
    pool = [max(full[max(0, i - 3):i + 4]) for i in range(nf)]       # +-30 ms tolerance for the coarse pass
    lpool = [max(low[max(0, i - 3):i + 4]) for i in range(nf)]
    t_first = drums[0][0]

    def score(k, c, pts, lw, fw):
        s = 0.0
        for t, pad in pts:
            f = int(round((k * t + c) / FRAME_MS))
            if 0 <= f < nf:
                s += (lw if pad == "kick" else fw)[f]
        return s

    # coarse: the first ~40 s of drums, a first note anywhere in the video's first 2 minutes, tempos +-6 %
    head = [p for p in drums if p[0] < t_first + 40000]
    lo = -t_first if lo_ms is None else lo_ms
    hi = min(nf * FRAME_MS, 120000) - t_first if hi_ms is None else hi_ms
    best = []
    for k in [1 + d / 1000 for d in range(-60, 61, 4)]:
        for c in range(int(lo), int(hi), 2 * FRAME_MS):
            best.append((score(k, c, head, lpool, pool), k, c))
    best.sort(reverse=True)
    # fine: whole song, around the 5 best coarse hits
    top = None
    for _, k0, c0 in best[:5]:
        for dk in range(-6, 7):
            k = k0 + dk / 2000
            for dc in range(-300, 301, FRAME_MS):
                s = score(k, c0 + dc, drums, low, full)
                if top is None or s > top[0]:
                    top = (s, k, c0 + dc)
    s, k, c = top
    return k, c, s / len(drums)


def local_offsets(chart, low, full, k, c, window_ms=6000):
    """Per window of the chart: how far (ms) the record is off the global fit. Positive = record is later.
    Each window searches near the previous one, so a record without a click track is followed as it drifts."""
    drums = [(n["time"], n["pad"]) for n in chart["notes"] if n["pad"] in ("kick", "snare", "crash")]
    nf, out, prev = len(full), [], 0
    t, end = drums[0][0], drums[-1][0]
    while t < end:
        pts = [p for p in drums if t <= p[0] < t + window_ms]
        if len(pts) >= 6:
            def sc(d):
                return sum((low if pad == "kick" else full)[f] for tt, pad in pts
                           if 0 <= (f := int(round((k * tt + c + d) / FRAME_MS))) < nf)
            scores = {d: sc(d) for d in range(prev - 120, prev + 121, FRAME_MS)}
            d = max(scores, key=scores.get)
            if scores[d] / len(pts) > 0.5:  # only trust windows with a clear match
                out.append((t + window_ms / 2, d))
                prev = d
        t += window_ms
    return out


def warp(chart, k, c, offs):
    """Moves every note to where the record plays it: video ms = k*t + c + local offset (interpolated, smoothed)."""
    if offs:
        sm = [(t, sorted(d for _, d in offs[max(0, i - 1):i + 2])[len(offs[max(0, i - 1):i + 2]) // 2])
              for i, (t, _) in enumerate(offs)]  # median of 3 drops one-off mismatches
    else:
        sm = [(0, 0)]

    def off(t):
        if t <= sm[0][0]:
            return sm[0][1]
        for (t0, d0), (t1, d1) in zip(sm, sm[1:]):
            if t <= t1:
                return d0 + (d1 - d0) * (t - t0) / (t1 - t0)
        return sm[-1][1]

    # chart time = video ms - c, so the video's 0:00 plays at chart ms -c and notes stay in the record's timing
    for n in chart["notes"]:
        n["time"] = round(k * n["time"] + off(n["time"]))
    chart["bpm"] = round(chart["bpm"] / k, 2)
    chart["youtube"]["startMs"] = round(-c)
    shift = 0
    lead = LEAD_IN_BARS * 4 * 60000 / chart["bpm"]
    if chart["notes"][0]["time"] < lead:  # keep the count-in bar free
        shift = math.ceil(lead - chart["notes"][0]["time"])
    for n in chart["notes"]:
        n["time"] += shift
    chart["youtube"]["startMs"] += shift


def download(vid, cache):
    os.makedirs(cache, exist_ok=True)
    for f in os.listdir(cache):
        if f.startswith(vid + "."):
            return os.path.join(cache, f)
    subprocess.run(["yt-dlp", "-q", "--no-update", "-f", "bestaudio/best", "-o", os.path.join(cache, "%(id)s.%(ext)s"),
                    f"https://www.youtube.com/watch?v={vid}"], check=True)
    return download(vid, cache)


def sync(path, do_warp=True):
    chart = json.load(open(path))
    if "youtube" not in chart:
        sys.exit("chart has no youtube field")
    audio = download(chart["youtube"]["id"], os.path.expanduser("~/Library/Caches/DrumHero/youtube"))
    print(f"audio: {audio}", file=sys.stderr)
    low, full = envelopes(audio)
    k, c, q = fit(chart, low, full)
    offs = local_offsets(chart, low, full, k, c) if do_warp else []
    print(f"fit: record tempo {chart['bpm'] / k:.2f} bpm (sheet {chart['bpm']}), first note at "
          f"{(k * chart['notes'][0]['time'] + c) / 1000:.2f} s in the video, match {q:.2f} (higher is better; trust a drift list below that changes smoothly)")
    if offs:
        print("local drift (ms) per 6 s: " + " ".join(f"{d:+d}" for _, d in offs))
    warp(chart, k, c, offs)
    json.dump(chart, open(path, "w"), indent=1)
    print(f"wrote {path}: youtube.startMs {chart['youtube']['startMs']}, bpm {chart['bpm']}")


# ---------- sheet pages for the editor ----------

def save_pages(sheet_id, images, data):
    """Copies the sheet images to data/sheets/<id>/page-N.png (macOS sips converts any image to PNG)."""
    out = os.path.join(data, "sheets", sheet_id)
    os.makedirs(out, exist_ok=True)
    for old in glob.glob(os.path.join(out, "page-*.png")):  # fewer images than last time must not leave stale pages
        os.remove(old)
    for n, img in enumerate(images, 1):
        dst = os.path.join(out, f"page-{n}.png")
        subprocess.run(["sips", "-s", "format", "png", img, "--out", dst], check=True, capture_output=True)
        print(f"wrote {dst}")


def check_lines(lines, pages):
    """Problems in a lines.json list (empty = fine): fields, pages that exist, bars in order with none missing."""
    if not lines:
        return ["lines.json is empty"]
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


# ---------- selftest ----------

def selftest():
    sheet = {"id": "t", "title": "T", "genre": "Test", "bpm": 120,
             "patterns": {"rock": {"hh": "xxxxxxxx", "kick": "x...x..x", "snare": "..x...x."},
                          "fill": {"snare": "xxxx xxxx xxxx ....", "crash": "x"}},
             "bars": ["rock*3", "fill", {"kick": "x", "crash": "x"}]}
    ch = build(sheet)
    assert ch["notes"][0] == {"time": 2000, "pad": "hh"}, ch["notes"][0]   # bar 1 is the count-in
    assert {"time": 2000, "pad": "kick"} in ch["notes"]
    assert sum(n["pad"] == "snare" for n in ch["notes"]) == 6 + 12
    assert ch["notes"][-1]["time"] == 10000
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
    # a fake record: drums 3.21 s into the video, played 1% slower than the sheet
    k, c = 1.01, 3210 - 1.01 * 2000
    nf = int((k * 10000 + c) / FRAME_MS) + 500
    low, full = [0.0] * nf, [0.0] * nf
    for n in ch["notes"]:
        f = round((k * n["time"] + c) / FRAME_MS)
        (low if n["pad"] == "kick" else full)[f] = 3.0
    kk, cc, _ = fit(ch, low, full)
    assert abs(kk - k) < 0.002 and abs((kk * 2000 + cc) - 3210) < 15, (kk, cc)
    print("selftest ok")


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
