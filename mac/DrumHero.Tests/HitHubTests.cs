using System.Net.WebSockets;
using System.Text;
using DrumHero.Server;
using Microsoft.Extensions.DependencyInjection;

namespace DrumHero.Tests;

public class HitHubTests
{
    [Fact]
    public async Task Broadcast_reaches_a_connected_websocket_client()
    {
        await using var app = ServerApp.Build(["--urls", "http://127.0.0.1:0", "--DataDir", Directory.CreateTempSubdirectory().FullName]);
        await app.StartAsync();
        var hub = app.Services.GetRequiredService<HitHub>();

        using var client = new ClientWebSocket();
        await client.ConnectAsync(new Uri(app.Urls.First().Replace("http", "ws") + "/ws"), CancellationToken.None);
        for (var i = 0; hub.ClientCount == 0 && i < 100; i++) await Task.Delay(10);

        var message = """{"type":"hit","note":38}""";
        hub.Broadcast(Encoding.UTF8.GetBytes(message));

        var buffer = new byte[256];
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var result = await client.ReceiveAsync(buffer, timeout.Token);
        Assert.Equal(message, Encoding.UTF8.GetString(buffer, 0, result.Count));

        await client.CloseAsync(WebSocketCloseStatus.NormalClosure, null, CancellationToken.None);
        for (var i = 0; hub.ClientCount != 0 && i < 100; i++) await Task.Delay(10);
        Assert.Equal(0, hub.ClientCount);
    }
}
