using System.Text.Json.Nodes;
using DrumHero.Mac;
using Melanchall.DryWetMidi.Common;
using Melanchall.DryWetMidi.Core;
using Microsoft.Extensions.Logging.Abstractions;

namespace DrumHero.Tests;

public class SongImportTests
{
    // 480 ticks per quarter. 120 BPM: a quarter is 500 ms, a bar 2000 ms.
    static MidiFile File(params (long Tick, MidiEvent Event)[] events)
    {
        long at = 0;
        var track = new TrackChunk();
        foreach (var (tick, e) in events.OrderBy(x => x.Tick))
        {
            e.DeltaTime = tick - at;
            at = tick;
            track.Events.Add(e);
        }
        var file = new MidiFile(track) { TimeDivision = new TicksPerQuarterNoteTimeDivision(480) };
        // Through bytes, as a real file: that is where velocity-0 note-ons become note-offs.
        using var bytes = new MemoryStream();
        file.Write(bytes);
        bytes.Position = 0;
        return MidiFile.Read(bytes);
    }

    static (long, MidiEvent)[] Hit(long tick, int note, int channel = 9) =>
    [
        (tick, new NoteOnEvent((SevenBitNumber)note, (SevenBitNumber)100) { Channel = (FourBitNumber)channel }),
        (tick + 60, new NoteOnEvent((SevenBitNumber)note, (SevenBitNumber)0) { Channel = (FourBitNumber)channel }),
    ];

    static MidiFile Song() => File([
        (0, new SetTempoEvent(500_000)), // 120 BPM
        ..Hit(0, 36), ..Hit(0, 42), ..Hit(0, 46), // kick, plus closed and open hat at once: one hat
        ..Hit(480, 38), ..Hit(480, 60, channel: 0), ..Hit(480, 56), // snare; a piano note; a cowbell
        (960, new SetTempoEvent(1_000_000)), // 60 BPM from 1 s
        ..Hit(1440, 36), // 960 ticks at 120 (1000 ms) + 480 at 60 (1000 ms)
    ]);

    [Fact]
    public void Converts_the_drum_channel_following_tempo_changes()
    {
        var r = SongImport.Convert(Song());
        Assert.Equal(120, r.Bpm);
        Assert.Equal(2000, r.ShiftMs); // first note at 0: one bar moved in for the count-in
        Assert.Equal(1, r.Unknown);
        Assert.Equal(
            new (int, string, string?)[] { (2000, "hh", null), (2000, "kick", null), (2500, "snare", null), (4000, "kick", null) },
            r.Notes.OrderBy(n => n.Time).ThenBy(n => n.Pad)); // 42 comes before 46 at 0: the closed hat is the one kept
    }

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

    [Fact]
    public void No_shift_when_the_song_starts_after_the_first_bar()
    {
        var r = SongImport.Convert(File([(0, new SetTempoEvent(500_000)), ..Hit(4 * 480, 36)]));
        Assert.Equal(0, r.ShiftMs);
        Assert.Equal(2000, r.Notes.Single().Time);
    }

    [Theory]
    [InlineData("Back In Black (Live)", "back-in-black-live")]
    [InlineData("Ölgemälde", "lgem-lde")]
    [InlineData("!!!", "song")]
    public void Ids_from_file_names(string name, string id) => Assert.Equal(id, SongImport.Id(name));

    [Fact]
    public void Imports_the_folder_keeping_edits_and_picking_up_audio_added_later()
    {
        var dir = Directory.CreateTempSubdirectory().FullName;
        try
        {
            Song().Write(Path.Combine(dir, "My Song.mid"));
            System.IO.File.WriteAllText(Path.Combine(dir, "broken.mid"), "not midi"); // skipped, does not stop the rest
            SongImport.Run(dir, NullLogger.Instance);

            var path = Path.Combine(dir, "My Song.json");
            var chart = JsonNode.Parse(System.IO.File.ReadAllText(path))!.AsObject();
            Assert.Equal("my-song", (string?)chart["id"]);
            Assert.Null(chart["audio"]);
            Assert.Equal(4, chart["notes"]!.AsArray().Count);
            Assert.False(System.IO.File.Exists(Path.Combine(dir, "broken.json")));

            chart["title"] = "My Song (edited)";
            System.IO.File.WriteAllText(path, chart.ToJsonString());
            System.IO.File.WriteAllBytes(Path.Combine(dir, "My Song.m4a"), [0]);
            SongImport.Run(dir, NullLogger.Instance);

            chart = JsonNode.Parse(System.IO.File.ReadAllText(path))!.AsObject();
            Assert.Equal("My Song.m4a", (string?)chart["audio"]);
            Assert.Equal(2000, (int?)chart["audioStartMs"]);
            Assert.Equal("My Song (edited)", (string?)chart["title"]);
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }
}
