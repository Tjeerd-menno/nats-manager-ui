using System.Diagnostics;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Application.Modules.JetStream.Ports;
using NatsManager.Infrastructure.Nats;
using NatsManager.Integration.Tests.Infrastructure;
using NatsEnvironment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Integration.Tests.Nats;

public sealed class NatsHealthCheckerTests(NatsFixture fixture) : NatsIntegrationTestBase(fixture)
{
    private static readonly ICredentialEncryptionService NoOpEncryption = new NoOpCredentialEncryptionService();

    [Fact]
    public async Task CheckHealthAsync_WithReachableServer_ShouldReturnSuccess()
    {
        var checker = new NatsHealthChecker(NoOpEncryption, NullLogger<NatsHealthChecker>());

        var elapsed = Stopwatch.StartNew();
        var result = await checker.CheckHealthAsync(NatsUrl, null, TestContext.Current.CancellationToken);
        elapsed.Stop();

        result.Reachable.ShouldBeTrue();
        result.LatencyMs.ShouldNotBeNull();
        result.LatencyMs!.Value.ShouldBeInRange(0, (int)elapsed.ElapsedMilliseconds);
        result.ServerVersion.ShouldNotBeNullOrEmpty();
        result.JetStreamAvailable.ShouldBeTrue();
    }

    [Theory]
    [InlineData(900, 0)]
    [InlineData(12_900, 12)]
    public async Task CheckHealthAsync_ReportsWholeMilliseconds(int microseconds, int expectedMs)
    {
        var clock = new ConnectionClock(TimeSpan.FromMicroseconds(microseconds));
        var checker = new NatsHealthChecker(NoOpEncryption, NullLogger<NatsHealthChecker>(), clock);

        var result = await checker.CheckHealthAsync(NatsUrl, null, TestContext.Current.CancellationToken);

        result.Reachable.ShouldBeTrue();
        result.LatencyMs.ShouldBe(expectedMs);
    }

    private sealed class ConnectionClock(TimeSpan step) : TimeProvider
    {
        private long _timestamp;
        public override long TimestampFrequency => TimeSpan.TicksPerSecond;
        public override long GetTimestamp() => Interlocked.Add(ref _timestamp, step.Ticks);
    }

    [Fact]
    public async Task CheckHealthAsync_WithExistingStream_ShouldReportJetStreamAvailable()
    {
        var ct = TestContext.Current.CancellationToken;
        var name = $"health-{Guid.NewGuid():N}";
        var writer = new JetStreamWriteAdapter(ConnectionFactory, NullLogger<JetStreamWriteAdapter>());
        await writer.CreateStreamAsync(new CreateStreamSpec
        {
            EnvironmentId = EnvironmentId,
            Name = name,
            Subjects = [name]
        }, ct);
        var checker = new NatsHealthChecker(NoOpEncryption, NullLogger<NatsHealthChecker>());

        var result = await checker.CheckHealthAsync(NatsEnvironment.Create(name, NatsUrl), ct);
        await writer.DeleteStreamAsync(EnvironmentId, name, ct);

        result.Reachable.ShouldBeTrue();
        result.JetStreamAvailable.ShouldBeTrue();
    }

    [Fact]
    public async Task CheckHealthAsync_WithUnreachableServer_ShouldReturnFailure()
    {
        var checker = new NatsHealthChecker(NoOpEncryption, NullLogger<NatsHealthChecker>());

        var result = await checker.CheckHealthAsync("nats://nonexistent-host:4222", null, TestContext.Current.CancellationToken);

        result.Reachable.ShouldBeFalse();
        result.LatencyMs.ShouldBeNull();
        result.ServerVersion.ShouldBeNull();
        result.JetStreamAvailable.ShouldBeFalse();
    }

    private sealed class NoOpCredentialEncryptionService : ICredentialEncryptionService
    {
        public string Encrypt(string plainText) => plainText;
        public string Decrypt(string cipherText) => cipherText;
    }
}
