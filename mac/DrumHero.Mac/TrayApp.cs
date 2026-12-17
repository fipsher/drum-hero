using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Media;
using Avalonia.Media.Imaging;

namespace DrumHero.Mac;

/// Menu-bar icon: shows the URL to open on the phone, and Quit (which also stops the backend).
sealed class TrayApp(string phoneUrl) : Application
{
    public override void OnFrameworkInitializationCompleted()
    {
        var desktop = (IClassicDesktopStyleApplicationLifetime)ApplicationLifetime!;

        var quit = new NativeMenuItem("Quit Drum Hero");
        quit.Click += (_, _) => desktop.Shutdown();

        var menu = new NativeMenu();
        menu.Items.Add(new NativeMenuItem($"Open on phone: {phoneUrl}") { IsEnabled = false });
        menu.Items.Add(new NativeMenuItemSeparator());
        menu.Items.Add(quit);

        TrayIcon.SetIcons(this, [new TrayIcon { Icon = DrawIcon(), ToolTipText = "Drum Hero", Menu = menu }]);
        base.OnFrameworkInitializationCompleted();
    }

    // shortcut: a drawn circle instead of real artwork; replace with an icon file when there is one.
    static WindowIcon DrawIcon()
    {
        var bitmap = new RenderTargetBitmap(new PixelSize(32, 32));
        using (var ctx = bitmap.CreateDrawingContext())
            ctx.DrawEllipse(Brushes.Black, new Pen(Brushes.Black, 2), new Point(16, 16), 12, 12);
        return new WindowIcon(bitmap);
    }
}
