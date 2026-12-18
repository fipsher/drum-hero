using System.Text.Json;
using System.Text.RegularExpressions;

namespace DrumHero.Server;

/// Storage: plain files in a data folder. `docs/<name>.json` for settings and progress,
/// `songs/*.json` for charts, `sheets/<id>/` for a song's original sheet. Both the Mac app (in-process) and the UI (over /api) use it.
public sealed partial class Store
{
    public const int MaxBytes = 1 << 20;
    public const int MaxSongBytes = 4 << 20; // a long song is a few thousand notes
    readonly string _docs;
    readonly string _songs;
    readonly string _sheets;
    readonly Lock _write = new();

    /// Raised after a doc is written, with its name.
    public event Action<string>? Changed;

    /// Run before songs are listed: the Mac app converts dropped .mid files here. Logic stays out of the backend.
    public Action? BeforeSongs { get; set; }

    /// Audio files a song may have, by extension. Formats iOS Safari can decode.
    public static readonly IReadOnlyDictionary<string, string> AudioTypes = new Dictionary<string, string>
    {
        [".mp3"] = "audio/mpeg", [".m4a"] = "audio/mp4", [".wav"] = "audio/wav", [".aac"] = "audio/aac",
    };

    public Store(string dataDir)
    {
        DataDir = dataDir;
        _docs = Directory.CreateDirectory(Path.Combine(dataDir, "docs")).FullName;
        _songs = Directory.CreateDirectory(Path.Combine(dataDir, "songs")).FullName;
        _sheets = Directory.CreateDirectory(Path.Combine(dataDir, "sheets")).FullName;
    }

    public string DataDir { get; }
    public string SongsDir => _songs;

    /// Full path of a song's audio file, or null. `file` comes from the network: a bare file name in songs/, nothing else.
    public string? AudioPath(string file)
    {
        if (file != Path.GetFileName(file) || file.StartsWith('.') || !AudioTypes.ContainsKey(Path.GetExtension(file).ToLowerInvariant()))
            return null;
        var path = Path.Combine(_songs, file);
        return File.Exists(path) ? path : null;
    }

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

    /// Lowercase letters, digits and dashes only: a name never becomes a path outside the data folder.
    public static bool IsValidName(string name) => NameRegex().IsMatch(name);

    public string? Read(string name)
    {
        if (!IsValidName(name)) throw new ArgumentException($"Bad doc name: {name}", nameof(name));
        var path = Path.Combine(_docs, name + ".json");
        return File.Exists(path) ? File.ReadAllText(path) : null;
    }

    /// Validates the JSON, then replaces the file atomically so a crash mid-write never leaves half a file.
    public void Write(string name, string json)
    {
        if (!IsValidName(name)) throw new ArgumentException($"Bad doc name: {name}", nameof(name));
        using (JsonDocument.Parse(json)) { } // throws JsonException on bad input
        var path = Path.Combine(_docs, name + ".json");
        lock (_write)
        {
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, json);
            File.Move(tmp, path, overwrite: true);
        }
        Changed?.Invoke(name);
    }

    /// Song ids as the UI accepts them (`[\w-]{1,60}`): a bare file name, never a path.
    public static bool IsValidSongId(string id) => SongIdRegex().IsMatch(id);

    /// Saves a song as songs/<id>.json (replacing one with that id, whose old file becomes <id>.json.bak), atomically, after checking it is JSON.
    public void WriteSong(string id, string json)
    {
        if (!IsValidSongId(id)) throw new ArgumentException($"Bad song id: {id}", nameof(id));
        using (JsonDocument.Parse(json)) { } // throws JsonException on bad input
        var path = Path.Combine(_songs, id + ".json");
        lock (_write)
        {
            if (File.Exists(path)) File.Copy(path, path + ".bak", overwrite: true); // one undo for a bad save
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, json);
            File.Move(tmp, path, overwrite: true);
        }
    }

    /// Every song file that parses as JSON, as raw JSON text. The UI validates the chart shape.
    public IEnumerable<string> Songs()
    {
        BeforeSongs?.Invoke();
        foreach (var path in Directory.EnumerateFiles(_songs, "*.json").Order())
        {
            string json;
            try
            {
                json = File.ReadAllText(path);
                using (JsonDocument.Parse(json)) { }
            }
            catch (Exception e) when (e is IOException or JsonException)
            {
                continue; // a broken file must not hide the other songs
            }
            yield return json;
        }
    }

    [GeneratedRegex("^[A-Za-z0-9_-]{1,60}$")]
    private static partial Regex SongIdRegex();

    [GeneratedRegex("^[a-z0-9-]{1,40}$")]
    private static partial Regex NameRegex();

    [GeneratedRegex(@"^[A-Za-z0-9_-]{1,60}\.(png|jpg|jpeg|webp)$")]
    private static partial Regex SheetImageRegex();
}
