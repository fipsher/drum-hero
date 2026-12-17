using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Threading.Channels;

namespace DrumHero.Server;

/// Relays messages from the Mac app to every connected UI. No game logic here.
public sealed class HitHub
{
    readonly ConcurrentDictionary<Guid, ChannelWriter<ReadOnlyMemory<byte>>> _clients = new();

    public int ClientCount => _clients.Count;

    /// Safe to call from the MIDI callback: never blocks, never touches disk.
    public void Broadcast(ReadOnlyMemory<byte> utf8Json)
    {
        foreach (var writer in _clients.Values)
            writer.TryWrite(utf8Json);
    }

    public async Task HandleAsync(WebSocket socket, CancellationToken ct)
    {
        // A WebSocket allows one send at a time, so each client gets its own send loop.
        var channel = Channel.CreateUnbounded<ReadOnlyMemory<byte>>(new() { SingleReader = true });
        var id = Guid.NewGuid();
        _clients[id] = channel.Writer;
        try
        {
            var sending = SendLoopAsync(socket, channel.Reader, ct);
            var buffer = new byte[1024];
            while (socket.State == WebSocketState.Open)
            {
                // UI → Mac messages are ignored for now; reading is how we notice the client left.
                var result = await socket.ReceiveAsync(buffer, ct);
                if (result.MessageType == WebSocketMessageType.Close)
                {
                    await socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, ct);
                    break;
                }
            }
            channel.Writer.TryComplete();
            await sending;
        }
        catch (Exception e) when (e is OperationCanceledException or WebSocketException)
        {
            // Client dropped (phone locked, Wi-Fi blip). Nothing to clean up beyond the finally.
        }
        finally
        {
            _clients.TryRemove(id, out _);
            channel.Writer.TryComplete();
        }
    }

    static async Task SendLoopAsync(WebSocket socket, ChannelReader<ReadOnlyMemory<byte>> reader, CancellationToken ct)
    {
        await foreach (var message in reader.ReadAllAsync(ct))
            await socket.SendAsync(message, WebSocketMessageType.Text, endOfMessage: true, ct);
    }
}
