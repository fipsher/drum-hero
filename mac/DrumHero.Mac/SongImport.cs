using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using DrumHero.Server;
using Melanchall.DryWetMidi.Common;
using Melanchall.DryWetMidi.Core;
using Melanchall.DryWetMidi.Interaction;
using Microsoft.Extensions.Logging;

namespace DrumHero.Mac;

/// Turns `songs/<name>.mid` (its General MIDI drum channel) into `songs/<name>.json`, the chart the UI plays.
/// `songs/<name>.mp3|m4a|wav|aac` next to it becomes the song's audio. Runs before every song listing,
/// so dropping files into the folder and refreshing the page is enough.
static partial class SongImport
{
    /// General MIDI drum notes → pads. Not the kit's PadMap: that is what the TD-1 sends, this is what files contain.
    static readonly Dictionary<int, string> Gm = new()
    {
        [35] = "kick", [36] = "kick",
        [37] = "snare", [38] = "snare", [39] = "snare", [40] = "snare",
        [41] = "t3", [43] = "t3", [45] = "t2", [47] = "t2", [48] = "t1", [50] = "t1",
        [42] = "hh", [44] = "hh", [46] = "hh",
        [49] = "crash", [52] = "crash", [55] = "crash", [57] = "crash",
        [51] = "ride", [53] = "ride", [59] = "ride",
    };

    /// GM notes that say how a pad is played (chart `art`). Display only.
    static readonly Dictionary<int, string> GmArt = new() { [46] = "open", [44] = "foot", [40] = "rim", [53] = "bell" };

    /// Two notes on one pad closer than this are one hit (e.g. closed + open hat together); the second could never be hit.
    const double SamePadMs = 25;
    static readonly FourBitNumber DrumChannel = (FourBitNumber)9; // MIDI channel 10
    static readonly Lock Gate = new();

    public record Result(double Bpm, int ShiftMs, List<(int Time, string Pad, string? Art)> Notes, int Unknown);

    /// The chart notes of a MIDI file. Times follow the file's tempo map, so tempo changes are exact.
    public static Result Convert(MidiFile file)
    {
        var tempo = file.GetTempoMap();
        // shortcut: one bpm per chart (metronome, bar numbers, stars); songs with tempo changes drift there. Upgrade: a tempo map in the chart.
        var bpm = Math.Clamp(Math.Round(tempo.GetTempoAtTime(new MidiTimeSpan(0)).BeatsPerMinute, 2), 30, 300);
        var notes = new List<(int Time, string Pad, string? Art)>();
        var last = new Dictionary<string, double>();
        var unknown = 0;
        foreach (var n in file.GetNotes().Where(n => n.Channel == DrumChannel).OrderBy(n => n.Time))
        {
            if (!Gm.TryGetValue(n.NoteNumber, out var pad)) { unknown++; continue; }
            var ms = n.TimeAs<MetricTimeSpan>(tempo).TotalMicroseconds / 1000.0;
            if (last.TryGetValue(pad, out var prev) && ms - prev < SamePadMs) continue;
            last[pad] = ms;
            notes.Add(((int)Math.Round(ms), pad, GmArt.GetValueOrDefault(n.NoteNumber)));
        }
        // The count-in needs one empty bar. Shift by a whole bar so the metronome stays on the song's beat.
        var barMs = 4 * 60000 / bpm;
        var shift = notes.Count > 0 && notes[0].Time < barMs ? (int)Math.Round(barMs) : 0;
        return new Result(bpm, shift, notes.Select(n => (n.Time + shift, n.Pad, n.Art)).ToList(), unknown);
    }

    /// Converts every .mid whose chart is missing or stale (the .mid or its audio changed). Keeps a title or genre edited in the chart.
    public static void Run(string dir, ILogger log)
    {
        lock (Gate)
            foreach (var mid in Directory.EnumerateFiles(dir).Where(p => Path.GetExtension(p).ToLowerInvariant() is ".mid" or ".midi"))
                try
                {
                    Import(mid, log);
                }
                catch (Exception e)
                {
                    log.LogWarning("Could not import {File}: {Error}", Path.GetFileName(mid), e.Message); // one bad file must not stop the rest
                }
    }

    static void Import(string mid, ILogger log)
    {
        var dir = Path.GetDirectoryName(mid)!;
        var name = Path.GetFileNameWithoutExtension(mid);
        var chartPath = Path.Combine(dir, name + ".json");
        var audio = Store.AudioTypes.Keys.Select(ext => name + ext).FirstOrDefault(f => File.Exists(Path.Combine(dir, f)));
        var info = new FileInfo(mid);
        var stamp = $"{info.Length}-{info.LastWriteTimeUtc.Ticks}";

        var old = File.Exists(chartPath) ? JsonNode.Parse(File.ReadAllText(chartPath)) as JsonObject : null;
        if (old is not null && (string?)old["midi"] == stamp && (string?)old["audio"] == audio) return;
        if ((bool?)old?["edited"] == true)
        {
            log.LogInformation("{File} changed, but {Chart} was edited in the app: not rebuilt. Delete it to re-import.", Path.GetFileName(mid), Path.GetFileName(chartPath));
            return;
        }

        var r = Convert(MidiFile.Read(mid));
        if (r.Notes.Count == 0)
        {
            log.LogWarning("{File}: no drum notes on MIDI channel 10, skipped", Path.GetFileName(mid));
            return;
        }
        var chart = new JsonObject
        {
            ["id"] = Id(name),
            ["title"] = (string?)old?["title"] ?? name,
            ["genre"] = (string?)old?["genre"] ?? "Imported",
            ["bpm"] = r.Bpm,
            ["audio"] = audio,
            ["audioStartMs"] = r.ShiftMs, // the .mid and the audio both start at 0; the shift moved the notes, so move the audio too
            ["midi"] = stamp,
            ["notes"] = new JsonArray(r.Notes.Select(n =>
            {
                var note = new JsonObject { ["time"] = n.Time, ["pad"] = n.Pad };
                if (n.Art is not null) note["art"] = n.Art;
                return (JsonNode)note;
            }).ToArray()),
        };
        var tmp = chartPath + ".tmp";
        File.WriteAllText(tmp, chart.ToJsonString());
        File.Move(tmp, chartPath, overwrite: true);
        log.LogInformation("Imported {File}: {Count} notes, {Bpm} BPM, audio {Audio}, {Unknown} non-kit notes dropped",
            Path.GetFileName(mid), r.Notes.Count, r.Bpm, audio ?? "none", r.Unknown);
    }

    /// File name → chart id (`^[\w-]{1,60}$`, what the UI accepts).
    public static string Id(string name)
    {
        var id = NotIdChars().Replace(name.ToLowerInvariant(), "-").Trim('-');
        return id.Length == 0 ? "song" : id[..Math.Min(60, id.Length)].TrimEnd('-');
    }

    [GeneratedRegex("[^a-z0-9]+")]
    private static partial Regex NotIdChars();
}
