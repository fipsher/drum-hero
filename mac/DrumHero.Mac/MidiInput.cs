using System.Text.Json;
using DrumHero.Server;
using Melanchall.DryWetMidi.Core;
using Melanchall.DryWetMidi.Multimedia;
using Microsoft.Extensions.Logging;

namespace DrumHero.Mac;

/// Reads the kit and pushes every hit to the UI the moment it arrives.
/// Looks for the kit every 2 s, so plugging it in (or out, or back in) needs no restart.
sealed class MidiInput : IDisposable
{
    static readonly TimeSpan Every = TimeSpan.FromSeconds(2);
    readonly HitHub _hub;
    readonly PadMap _pads;
    readonly ILogger _log;
    readonly Lock _lock = new();
    readonly Timer _timer;
    InputDevice? _device;
    bool _warned;

    public MidiInput(HitHub hub, PadMap pads, ILogger log)
    {
        _hub = hub;
        _pads = pads;
        _log = log;
        _timer = new Timer(_ => Check(), null, TimeSpan.Zero, Every);
    }

    /// The connected kit's name, or null while none is plugged in. Read by the status window.
    public string? KitName { get; private set; }

    /// The device to listen to: the TD-1 if present, else any MIDI input.
    public static string? Pick(IEnumerable<string> names)
    {
        var list = names.ToList();
        return list.FirstOrDefault(n => n.Contains("TD-1", StringComparison.OrdinalIgnoreCase)) ?? list.FirstOrDefault();
    }

    void Check()
    {
        lock (_lock)
        {
            List<InputDevice> devices;
            try
            {
                devices = InputDevice.GetAll().ToList();
            }
            catch (Exception e)
            {
                _log.LogWarning("Listing MIDI devices failed: {Error}", e.Message);
                return;
            }
            try
            {
                var wanted = Pick(devices.Select(d => d.Name));
                if (_device is not null && _device.Name == wanted) return; // still here, still the best one
                if (_device is not null)
                {
                    _log.LogWarning("MIDI device {Name} gone or replaced", _device.Name);
                    Close();
                }
                if (wanted is null)
                {
                    if (!_warned) _log.LogWarning("No MIDI input found. Plug in the kit; it is picked up automatically.");
                    _warned = true;
                    return;
                }
                var device = devices.First(d => d.Name == wanted);
                device.EventReceived += OnEvent;
                device.StartEventsListening();
                _device = device;
                KitName = device.Name;
                _warned = false;
                _log.LogInformation("Listening to MIDI device {Name}", device.Name);
            }
            catch (Exception e)
            {
                _log.LogWarning("Opening MIDI device failed, retrying: {Error}", e.Message);
                Close();
            }
            finally
            {
                foreach (var d in devices.Where(d => d != _device)) d.Dispose();
            }
        }
    }

    void OnEvent(object? sender, MidiEventReceivedEventArgs e)
    {
        // Stamp first: this is the most accurate moment we will ever know about the hit.
        var t = MacClock.Now;
        if (e.Event is NoteOnEvent note && note.Velocity > 0) // velocity 0 = note-off on some modules
            _hub.Broadcast(JsonSerializer.SerializeToUtf8Bytes(new
            {
                type = "hit", note = (int)note.NoteNumber, pad = _pads.PadOf(note.NoteNumber), velocity = (int)note.Velocity, t,
            }));
    }

    void Close()
    {
        if (_device is null) return;
        _device.EventReceived -= OnEvent;
        try { _device.StopEventsListening(); } catch (Exception) { /* already unplugged */ }
        _device.Dispose();
        _device = null;
        KitName = null;
    }

    public void Dispose()
    {
        _timer.Dispose();
        lock (_lock) Close();
    }
}
