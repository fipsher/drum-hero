using System.Net;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Threading;
using DrumHero.Mac;
using DrumHero.Server;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

// Synchronous on purpose: on macOS Avalonia must run on the main thread, and an await could move us off it.
var web = ServerApp.Build(args);
web.StartAsync().GetAwaiter().GetResult();

var hub = web.Services.GetRequiredService<HitHub>();
var store = web.Services.GetRequiredService<Store>();
store.BeforeSongs = () => SongImport.Run(store.SongsDir, web.Logger);
var pads = new PadMap(store, web.Logger);
using var midi = new MidiInput(hub, pads, web.Logger);

// SIGTERM (logout, Aspire stop) stops the web host but not the UI loop; close the UI too so the process exits.
web.Lifetime.ApplicationStopping.Register(() => Dispatcher.UIThread.Post(() =>
    (Application.Current?.ApplicationLifetime as IClassicDesktopStyleApplicationLifetime)?.Shutdown()));

AppBuilder.Configure(() => new StatusApp(PhoneUrl(web.Urls), store.SongsDir, () => midi.KitName, () => hub.ClientCount))
    .UsePlatformDetect()
    .StartWithClassicDesktopLifetime(args, ShutdownMode.OnMainWindowClose);

// Closing the window / Quit / Cmd-Q / logout all land here: the backend dies with the app.
web.Logger.LogInformation("UI closed, stopping backend");
midi.Dispose();
// Task.Run: Avalonia's sync context is still installed but no longer pumping, so awaiting on it would deadlock.
Task.Run(() => web.StopAsync()).GetAwaiter().GetResult();

static string PhoneUrl(ICollection<string> urls)
{
    // In dev (Aspire) the game is served by Vite, which proxies to us: point the window and the phone there.
    var port = int.TryParse(Environment.GetEnvironmentVariable("GamePort"), out var p)
        ? p
        : new Uri(urls.First().Replace("0.0.0.0", "localhost")).Port;
    var host = Dns.GetHostName();
    if (!host.EndsWith(".local")) host += ".local";
    return $"http://{host}:{port}";
}
