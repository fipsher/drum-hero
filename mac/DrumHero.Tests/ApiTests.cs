using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using DrumHero.Server;

namespace DrumHero.Tests;

public class ApiTests : IAsyncLifetime
{
    readonly string _data = Directory.CreateTempSubdirectory().FullName;
    Microsoft.AspNetCore.Builder.WebApplication _app = null!;
    HttpClient _http = null!;

    public async Task InitializeAsync()
    {
        _app = ServerApp.Build(["--urls", "http://127.0.0.1:0", "--DataDir", _data]);
        await _app.StartAsync();
        _http = new HttpClient { BaseAddress = new Uri(_app.Urls.First()) };
    }

    public async Task DisposeAsync()
    {
        _http.Dispose();
        await _app.DisposeAsync();
        Directory.Delete(_data, recursive: true);
    }

    [Fact]
    public async Task Doc_round_trips_and_lands_on_disk()
    {
        Assert.Equal(HttpStatusCode.NotFound, (await _http.GetAsync("/api/docs/progress")).StatusCode);
        var put = await _http.PutAsync("/api/docs/progress", new StringContent("""{"best":{"a":0.9}}"""));
        Assert.Equal(HttpStatusCode.NoContent, put.StatusCode);
        Assert.Equal("""{"best":{"a":0.9}}""", await _http.GetStringAsync("/api/docs/progress"));
        Assert.True(File.Exists(Path.Combine(_data, "docs", "progress.json")));
    }

    [Fact]
    public async Task Rejects_bad_json_and_bad_names()
    {
        Assert.Equal(HttpStatusCode.BadRequest, (await _http.PutAsync("/api/docs/progress", new StringContent("{nope"))).StatusCode);
        Assert.False(File.Exists(Path.Combine(_data, "docs", "progress.json")));
        Assert.Equal(HttpStatusCode.BadRequest, (await _http.GetAsync("/api/docs/..%2F..%2Fetc")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await _http.GetAsync("/api/docs/Progress")).StatusCode);
    }

    [Fact]
    public async Task Songs_lists_every_valid_file_and_skips_broken_ones()
    {
        File.WriteAllText(Path.Combine(_data, "songs", "a.json"), """{"id":"a"}""");
        File.WriteAllText(Path.Combine(_data, "songs", "b.json"), "{broken");
        using var doc = JsonDocument.Parse(await _http.GetStringAsync("/api/songs"));
        Assert.Equal("a", doc.RootElement.EnumerateArray().Single().GetProperty("id").GetString());
    }

    [Fact]
    public async Task Ping_gets_a_pong_with_the_mac_clock()
    {
        using var ws = new ClientWebSocket();
        await ws.ConnectAsync(new Uri(_app.Urls.First().Replace("http", "ws") + "/ws"), CancellationToken.None);
        var before = MacClock.Now;
        await ws.SendAsync(Encoding.UTF8.GetBytes("""{"type":"ping","id":7}"""), WebSocketMessageType.Text, true, CancellationToken.None);

        var buffer = new byte[256];
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var result = await ws.ReceiveAsync(buffer, timeout.Token);
        using var pong = JsonDocument.Parse(buffer.AsMemory(0, result.Count));
        Assert.Equal("pong", pong.RootElement.GetProperty("type").GetString());
        Assert.Equal(7, pong.RootElement.GetProperty("id").GetDouble());
        var t = pong.RootElement.GetProperty("t").GetDouble();
        Assert.InRange(t, before, MacClock.Now);
    }

    [Theory]
    [InlineData("""{"type":"hit"}""")]
    [InlineData("""{"type":"ping"}""")]
    [InlineData("not json")]
    [InlineData("[1]")]
    public void Only_a_ping_with_an_id_gets_a_pong(string message) => Assert.Null(HitHub.Pong(Encoding.UTF8.GetBytes(message)));

    [Fact]
    public async Task Serves_song_audio_and_nothing_else()
    {
        File.WriteAllBytes(Path.Combine(_data, "songs", "My Song.mp3"), [1, 2, 3, 4]);
        File.WriteAllText(Path.Combine(_data, "docs", "secret.mp3"), "no");
        var ok = await _http.GetAsync("/api/songs/audio/My%20Song.mp3");
        Assert.Equal("audio/mpeg", ok.Content.Headers.ContentType?.MediaType);
        Assert.Equal(new byte[] { 1, 2, 3, 4 }, await ok.Content.ReadAsByteArrayAsync());

        var range = new HttpRequestMessage(HttpMethod.Get, "/api/songs/audio/My%20Song.mp3");
        range.Headers.Range = new System.Net.Http.Headers.RangeHeaderValue(1, 2);
        Assert.Equal(HttpStatusCode.PartialContent, (await _http.SendAsync(range)).StatusCode);

        foreach (var bad in new[] { "..%2Fdocs%2Fsecret.mp3", "missing.mp3", ".hidden.mp3", "My%20Song.json" })
            Assert.Equal(HttpStatusCode.NotFound, (await _http.GetAsync($"/api/songs/audio/{bad}")).StatusCode);
    }

    [Fact]
    public async Task Saves_an_imported_song_and_lists_it()
    {
        var song = """{"id":"my_Song-1","title":"Mine","genre":"Rock","bpm":90,"notes":[{"time":0,"pad":"kick"}]}""";
        Assert.Equal(HttpStatusCode.NoContent, (await _http.PutAsync("/api/songs/my_Song-1", new StringContent(song))).StatusCode);
        Assert.Equal(song, File.ReadAllText(Path.Combine(_data, "songs", "my_Song-1.json")));
        Assert.Contains("\"Mine\"", await _http.GetStringAsync("/api/songs"));

        Assert.Equal(HttpStatusCode.BadRequest, (await _http.PutAsync("/api/songs/my_Song-1", new StringContent("{nope"))).StatusCode);
        Assert.Equal(song, File.ReadAllText(Path.Combine(_data, "songs", "my_Song-1.json"))); // a bad upload leaves the old file
        Assert.Equal(HttpStatusCode.BadRequest, (await _http.PutAsync("/api/songs/a.b", new StringContent(song))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await _http.PutAsync("/api/songs/..%2Fdocs%2Fpadmap", new StringContent(song))).StatusCode);
    }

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
}
