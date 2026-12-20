using System.Text.Json;
using DrumHero.Server;
using Microsoft.Extensions.Logging;

namespace DrumHero.Mac;

/// MIDI note → pad, kept as data in storage (`docs/padmap.json`) because the module can be remapped.
/// Reloads when the doc changes; the MIDI callback only ever reads one immutable dictionary.
sealed class PadMap
{
    public const string DocName = "padmap";
    static readonly HashSet<string> Pads = ["kick", "snare", "hh", "t1", "t2", "t3", "crash", "ride"];

    /// Roland TD-1 defaults (CLAUDE.md). Written to storage on first run so it can be edited there.
    public static readonly IReadOnlyDictionary<int, string> Td1 = new Dictionary<int, string>
    {
        [36] = "kick", [38] = "snare", [40] = "snare", [48] = "t1", [45] = "t2", [43] = "t3",
        [42] = "hh", [46] = "hh", [44] = "hh", [22] = "hh", [26] = "hh", [49] = "crash", [55] = "crash", [51] = "ride", [59] = "ride", [53] = "ride",
    };

    readonly Store _store;
    readonly ILogger _log;
    volatile IReadOnlyDictionary<int, string> _map = Td1;

    public PadMap(Store store, ILogger log)
    {
        _store = store;
        _log = log;
        if (store.Read(DocName) is null) store.Write(DocName, JsonSerializer.Serialize(Td1));
        Load();
        store.Changed += name => { if (name == DocName) Load(); };
    }

    public string? PadOf(int note) => _map.GetValueOrDefault(note);

    void Load()
    {
        try
        {
            _map = Parse(_store.Read(DocName) ?? "{}");
        }
        catch (Exception e) when (e is JsonException or FormatException)
        {
            _log.LogWarning("Ignoring bad {Doc}.json ({Error}); keeping the previous pad map", DocName, e.Message);
        }
    }

    /// `{"36":"kick",...}`. Throws FormatException on a note outside 0–127 or an unknown pad.
    public static IReadOnlyDictionary<int, string> Parse(string json)
    {
        var raw = JsonSerializer.Deserialize<Dictionary<string, string>>(json) ?? [];
        var map = new Dictionary<int, string>();
        foreach (var (key, pad) in raw)
        {
            if (!int.TryParse(key, out var note) || note is < 0 or > 127) throw new FormatException($"Bad MIDI note: {key}");
            if (!Pads.Contains(pad)) throw new FormatException($"Unknown pad: {pad}");
            map[note] = pad;
        }
        return map;
    }
}
