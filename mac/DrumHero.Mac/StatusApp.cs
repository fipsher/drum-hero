using System.Diagnostics;
using System.Runtime.InteropServices;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Controls.Primitives;
using Avalonia.Controls.Shapes;
using Avalonia.Input.Platform;
using Avalonia.Layout;
using Avalonia.Media;
using Avalonia.Media.Imaging;
using Avalonia.Platform;
using Avalonia.Styling;
using Avalonia.Themes.Fluent;
using Avalonia.Threading;
using QRCoder;

namespace DrumHero.Mac;

/// A normal Dock app whose window is the game itself (the same web UI the phone opens), with a slim status strip on top.
/// Closing the window quits the app, which also stops the backend.
sealed class StatusApp(string phoneUrl, string songsDir, Func<string?> kitName, Func<int> phones) : Application
{
    public override void Initialize()
    {
        Name = "Drum Hero";
        RequestedThemeVariant = ThemeVariant.Dark;
        Styles.Add(new FluentTheme());
    }

    public override void OnFrameworkInitializationCompleted()
    {
        var desktop = (IClassicDesktopStyleApplicationLifetime)ApplicationLifetime!;
        desktop.MainWindow = new StatusWindow(phoneUrl, songsDir, kitName, phones, desktop.Shutdown);
        base.OnFrameworkInitializationCompleted();
    }
}

sealed class StatusWindow : Window
{
    static readonly IBrush Ok = Brush.Parse("#7BE0A4");
    static readonly IBrush Warn = Brush.Parse("#F2C77A");
    static readonly IBrush Muted = Brush.Parse("#9AA0AC");

    public StatusWindow(string phoneUrl, string songsDir, Func<string?> kitName, Func<int> phones, Action<int> quit)
    {
        Title = "Drum Hero";
        Width = 1100;
        Height = 820;
        MinWidth = 420;
        MinHeight = 500;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Background = Brush.Parse("#0E0F13");

        var (kitRow, kitDot, kitText) = StatusRow();
        var (phoneRow, phoneDot, phoneText) = StatusRow();
        void ShowStatus()
        {
            var kit = kitName();
            kitDot.Fill = kit is null ? Warn : Ok;
            kitText.Text = kit is null ? "Kit: not found, plug it in by USB" : $"Kit: {kit}";
            var n = phones() - 1; // this window's game page is one of the clients
            phoneDot.Fill = n > 0 ? Ok : Muted;
            phoneText.Text = n switch { <= 0 => "Phone: not connected", 1 => "Phone: connected", _ => $"Phones: {n}" };
        }
        ShowStatus();
        // Kit and phones come and go (USB, screen lock, Wi-Fi); once a second is plenty for a status line.
        new DispatcherTimer(TimeSpan.FromSeconds(1), DispatcherPriority.Background, (_, _) => ShowStatus()).Start();

        // The game page this Mac serves, on localhost: the same build and data the phone gets.
        var gameUrl = new UriBuilder(phoneUrl) { Host = "localhost" }.Uri;
        var web = new NativeWebView { Source = gameUrl };
        // WebKit treats a page whose window is covered as hidden and throttles it: drum sounds came ~250 ms late.
        // The game often sits behind other windows (phone as screen, laptop for sound), so it must never count as hidden.
        web.NavigationCompleted += (_, _) => WebKitOcclusion.Disable(web);
        web.NewWindowRequested += (_, e) =>
        {
            // Links that want a new window (YouTube's own buttons) open in the real browser, not inside the game.
            e.Handled = true;
            if (e.Request is { Scheme: "http" or "https" } url) Process.Start("open", url.ToString());
        };

        var copy = new Button { Content = "Copy address" };
        copy.Click += async (_, _) => await Clipboard!.SetTextAsync(phoneUrl);
        var open = new Button { Content = "Open in browser" };
        open.Click += (_, _) => Process.Start("open", gameUrl.ToString());
        var phoneButton = new Button
        {
            Content = "Phone link",
            Flyout = new Flyout
            {
                Content = new StackPanel
                {
                    Spacing = 10, Width = 260,
                    Children =
                    {
                        new TextBlock { Text = "Open on your phone (same Wi-Fi):", Foreground = Muted },
                        new SelectableTextBlock { Text = phoneUrl, FontSize = 15, FontWeight = FontWeight.SemiBold },
                        new Image { Source = QrCode(phoneUrl), Width = 168, Height = 168, HorizontalAlignment = HorizontalAlignment.Left },
                        new TextBlock { Text = "Scan with the iPhone camera.", Foreground = Muted, FontSize = 12 },
                        new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, Children = { copy, open } },
                    },
                },
            },
        };

        var songs = new Button { Content = "Songs folder" };
        songs.Click += (_, _) => Process.Start("open", songsDir);

        var strip = new DockPanel
        {
            Margin = new Thickness(12, 8),
            Children =
            {
                new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, [DockPanel.DockProperty] = Dock.Right, Children = { songs, phoneButton } },
                new StackPanel { Orientation = Orientation.Horizontal, Spacing = 20, VerticalAlignment = VerticalAlignment.Center, Children = { kitRow, phoneRow } },
            },
        };
        DockPanel.SetDock(strip, Dock.Top);
        Content = new DockPanel { Children = { strip, web } };
    }

    static (Control row, Ellipse dot, TextBlock text) StatusRow()
    {
        var dot = new Ellipse { Width = 8, Height = 8, VerticalAlignment = VerticalAlignment.Center };
        var text = new TextBlock { FontSize = 13, VerticalAlignment = VerticalAlignment.Center, TextWrapping = TextWrapping.Wrap };
        return (new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, Children = { dot, text } }, dot, text);
    }

    static Bitmap QrCode(string text)
    {
        using var generator = new QRCodeGenerator();
        using var data = generator.CreateQrCode(text, QRCodeGenerator.ECCLevel.M);
        return new Bitmap(new MemoryStream(new PngByteQRCode(data).GetGraphic(8)));
    }
}

/// Turns off WebKit's window-occlusion detection for the game's web view (WKWebView SPI, macOS 10.13+), so a covered
/// window keeps full priority: hits and drum sounds stay on time. Harmless elsewhere: no-op if the selector is missing.
static class WebKitOcclusion
{
    const string Objc = "/usr/lib/libobjc.A.dylib";
    [DllImport(Objc)] static extern IntPtr sel_registerName(string name);
    [DllImport(Objc, EntryPoint = "objc_msgSend")] static extern bool SendBool(IntPtr receiver, IntPtr selector, IntPtr arg);
    [DllImport(Objc, EntryPoint = "objc_msgSend")] static extern void SendSetBool(IntPtr receiver, IntPtr selector, bool value);

    public static void Disable(NativeWebView web)
    {
        if (web.TryGetPlatformHandle() is not IAppleWKWebViewPlatformHandle { WKWebView: var wk and not 0 }) return;
        var set = sel_registerName("_setWindowOcclusionDetectionEnabled:");
        if (SendBool(wk, sel_registerName("respondsToSelector:"), set)) SendSetBool(wk, set, false);
    }
}

