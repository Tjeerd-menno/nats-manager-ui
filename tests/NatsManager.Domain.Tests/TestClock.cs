namespace NatsManager.Domain.Tests;

internal sealed class TestClock : TimeProvider
{
    public DateTimeOffset UtcNow { get; set; } = new(2025, 6, 1, 12, 0, 0, TimeSpan.Zero);

    public override DateTimeOffset GetUtcNow() => UtcNow;
}
