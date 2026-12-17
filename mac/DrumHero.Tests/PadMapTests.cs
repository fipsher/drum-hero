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
