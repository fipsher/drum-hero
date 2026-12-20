using DrumHero.Mac;

namespace DrumHero.Tests;

public class PadMapTests
{
    [Fact]
    public void Parses_note_to_pad() =>
        Assert.Equal("snare", PadMap.Parse("""{"38":"snare","36":"kick"}""")[38]);

    [Theory]
    [InlineData("""{"200":"kick"}""")]
    [InlineData("""{"x":"kick"}""")]
    [InlineData("""{"36":"cowbell"}""")]
    public void Rejects_bad_entries(string json) => Assert.Throws<FormatException>(() => PadMap.Parse(json));

    [Fact]
    public void Td1_defaults_include_edge_notes()
    {
        // The TD-1KPX hi-hat sends 22 (closed edge) and 26 (open edge) when hit with the stick's shoulder.
        Assert.Equal("hh", PadMap.Td1[22]);
        Assert.Equal("hh", PadMap.Td1[26]);
        Assert.Equal("crash", PadMap.Td1[55]); // crash edge
        Assert.Equal("ride", PadMap.Td1[59]); // ride edge
    }

    [Fact]
    public void Td1_defaults_survive_a_round_trip() =>
        Assert.Equal(PadMap.Td1, PadMap.Parse(System.Text.Json.JsonSerializer.Serialize(PadMap.Td1)));
}

public class KitPickTests
{
    [Theory]
    [InlineData(new[] { "IAC Bus 1", "TD-1KPX" }, "TD-1KPX")]
    [InlineData(new[] { "IAC Bus 1" }, "IAC Bus 1")]
    [InlineData(new string[0], null)]
    public void Prefers_the_TD1_then_any_input(string[] names, string? expected) =>
        Assert.Equal(expected, MidiInput.Pick(names));
}
