using System.Diagnostics;
using System.Text.Json;
using DrumHero.Server;
using Melanchall.DryWetMidi.Core;
using Melanchall.DryWetMidi.Multimedia;
using Microsoft.Extensions.Logging;

namespace DrumHero.Mac;

/// Reads the kit and pushes every hit to the UI the moment it arrives.
static class MidiInput
{
    static readonly long Start = Stopwatch.GetTimestamp();

    // shortcut: picks the kit once at startup, no hot-plug; restart the app after plugging the kit in. Upgrade when that gets annoying.
    public static InputDevice? Open(HitHub hub, ILogger log)
    {
        var devices = InputDevice.GetAll().ToList();
        var device = devices.FirstOrDefault(d => d.Name.Contains("TD-1", StringComparison.OrdinalIgnoreCase))
                     ?? devices.FirstOrDefault();
        foreach (var other in devices.Where(d => d != device))
            other.Dispose();

        if (device is null)
        {
            log.LogWarning("No MIDI input found. Plug in the kit and restart.");
            return null;
        }

        device.EventReceived += (_, e) =>
        {
            // Stamp first: this is the most accurate moment we will ever know about the hit.
            var t = Stopwatch.GetElapsedTime(Start).TotalMilliseconds;
            if (e.Event is NoteOnEvent note && note.Velocity > 0) // velocity 0 = note-off on some modules
                hub.Broadcast(JsonSerializer.SerializeToUtf8Bytes(
                    new { type = "hit", note = (int)note.NoteNumber, velocity = (int)note.Velocity, t }));
        };
        device.StartEventsListening();
        log.LogInformation("Listening to MIDI device {Name}", device.Name);
        return device;
    }
}
