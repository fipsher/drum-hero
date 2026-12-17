using System.Diagnostics;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Controls.Shapes;
using Avalonia.Input.Platform;
using Avalonia.Layout;
using Avalonia.Media;
using Avalonia.Media.Imaging;
using Avalonia.Styling;
using Avalonia.Themes.Fluent;
using Avalonia.Threading;
using QRCoder;

namespace DrumHero.Mac;

/// A normal Dock app with one small status window (a menu-bar icon got lost among the others).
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
        Width = 400;
        SizeToContent = SizeToContent.Height;
        CanResize = false;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Background = Brush.Parse("#0E0F13");

        var (kitRow, kitDot, kitText) = StatusRow();
        var (phoneRow, phoneDot, phoneText) = StatusRow();
        void ShowStatus()
        {
            var kit = kitName();
            kitDot.Fill = kit is null ? Warn : Ok;
            kitText.Text = kit is null ? "Kit: not found. Plug it in by USB." : $"Kit: {kit}";
            var n = phones();
            phoneDot.Fill = n > 0 ? Ok : Warn;
            phoneText.Text = n switch { 0 => "Phone: not connected", 1 => "Phone: connected", _ => $"Phones: {n} connected" };
        }
        ShowStatus();
        // Kit and phones come and go (USB, screen lock, Wi-Fi); once a second is plenty for a status line.
        new DispatcherTimer(TimeSpan.FromSeconds(1), DispatcherPriority.Background, (_, _) => ShowStatus()).Start();

        var copy = new Button { Content = "Copy address" };
        copy.Click += async (_, _) => await Clipboard!.SetTextAsync(phoneUrl);
        var open = new Button { Content = "Open in browser" };
        open.Click += (_, _) => Process.Start("open", new UriBuilder(phoneUrl) { Host = "localhost" }.Uri.ToString());
        var songs = new Button { Content = "Open songs folder" };
        songs.Click += (_, _) => Process.Start("open", songsDir);
        var quitButton = new Button { Content = "Quit" };
        quitButton.Click += (_, _) => quit(0);

        Content = new StackPanel
        {
            Margin = new Thickness(24),
            Spacing = 14,
            Children =
            {
                new TextBlock { Text = "Drum Hero", FontSize = 24, FontWeight = FontWeight.Bold },
                kitRow,
                phoneRow,
                new TextBlock { Text = "Open on your phone (same Wi-Fi):", Foreground = Muted, Margin = new Thickness(0, 6, 0, 0) },
                new SelectableTextBlock { Text = phoneUrl, FontSize = 16, FontWeight = FontWeight.SemiBold },
                new Image { Source = QrCode(phoneUrl), Width = 168, Height = 168, HorizontalAlignment = HorizontalAlignment.Left },
                new TextBlock { Text = "Scan with the iPhone camera.", Foreground = Muted, FontSize = 12 },
                new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, Margin = new Thickness(0, 6, 0, 0), Children = { copy, open, quitButton } },
                new TextBlock
                {
                    Text = "Add a song: put its .mid (and .mp3 or .m4a with the same name) in the songs folder, then refresh the page.",
                    Foreground = Muted, FontSize = 12, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 6, 0, 0),
                },
                songs,
            },
        };
    }

    static (Control row, Ellipse dot, TextBlock text) StatusRow()
    {
        var dot = new Ellipse { Width = 10, Height = 10, VerticalAlignment = VerticalAlignment.Center };
        var text = new TextBlock { FontSize = 15, VerticalAlignment = VerticalAlignment.Center, TextWrapping = TextWrapping.Wrap };
        return (new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10, Children = { dot, text } }, dot, text);
    }

    static Bitmap QrCode(string text)
    {
        using var generator = new QRCodeGenerator();
        using var data = generator.CreateQrCode(text, QRCodeGenerator.ECCLevel.M);
        return new Bitmap(new MemoryStream(new PngByteQRCode(data).GetGraphic(8)));
    }
}
