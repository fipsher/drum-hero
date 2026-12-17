using System.Diagnostics;

namespace DrumHero.Server;

/// The Mac's one monotonic clock: hit stamps and pong replies use it, so the UI can map both onto its own clock.
public static class MacClock
{
    static readonly long Start = Stopwatch.GetTimestamp();

    /// Milliseconds since the app started.
    public static double Now => Stopwatch.GetElapsedTime(Start).TotalMilliseconds;
}
