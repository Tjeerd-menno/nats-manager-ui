using NatsManager.Application.Modules.JetStream.Ports;
using NatsManager.Infrastructure.Nats;
using NatsManager.Integration.Tests.Infrastructure;

namespace NatsManager.Integration.Tests.Nats;

public sealed class JetStreamReadWriteAdapterTests(NatsFixture fixture) : NatsIntegrationTestBase(fixture)
{
    private JetStreamReadAdapter CreateReadAdapter() => new(ConnectionFactory);

    private JetStreamWriteAdapter CreateWriteAdapter() => new(ConnectionFactory, NullLogger<JetStreamWriteAdapter>());

    [Fact]
    public async Task CreateStream_ThenListStreams_ShouldContainCreatedStream()
    {
        var ct = TestContext.Current.CancellationToken;
        var readAdapter = CreateReadAdapter();
        var writeAdapter = CreateWriteAdapter();
        var streamName = $"test-{Guid.NewGuid():N}"[..20];

        await writeAdapter.CreateStreamAsync(new CreateStreamSpec
        {
            EnvironmentId = EnvironmentId,
            Name = streamName,
            Subjects = [$"{streamName}.>"]
        }, ct);

        var streams = await readAdapter.ListStreamsAsync(EnvironmentId, ct);

        streams.ShouldContain(s => s.Name == streamName);
    }

    [Fact]
    public async Task GetStreamAsync_WithExistingStream_ShouldReturnStreamInfo()
    {
        var ct = TestContext.Current.CancellationToken;
        var readAdapter = CreateReadAdapter();
        var writeAdapter = CreateWriteAdapter();
        var streamName = $"test-{Guid.NewGuid():N}"[..20];
        await writeAdapter.CreateStreamAsync(new CreateStreamSpec
        {
            EnvironmentId = EnvironmentId,
            Name = streamName,
            Subjects = [$"{streamName}.>"]
        }, ct);

        var info = await readAdapter.GetStreamAsync(EnvironmentId, streamName, ct);

        info.ShouldNotBeNull();
        info!.Name.ShouldBe(streamName);
    }

    [Fact]
    public async Task GetStreamAsync_WithNonExistentStream_ShouldReturnNull()
    {
        var readAdapter = CreateReadAdapter();

        var result = await readAdapter.GetStreamAsync(EnvironmentId, "nonexistent-stream", TestContext.Current.CancellationToken);

        result.ShouldBeNull();
    }

    [Fact]
    public async Task GetStreamConfigAsync_ShouldReturnConfig()
    {
        var ct = TestContext.Current.CancellationToken;
        var readAdapter = CreateReadAdapter();
        var writeAdapter = CreateWriteAdapter();
        var streamName = $"test-{Guid.NewGuid():N}"[..20];
        await writeAdapter.CreateStreamAsync(new CreateStreamSpec
        {
            EnvironmentId = EnvironmentId,
            Name = streamName,
            Subjects = [$"{streamName}.>"],
            RetentionPolicy = "Limits",
            StorageType = "Memory"
        }, ct);

        var config = await readAdapter.GetStreamConfigAsync(EnvironmentId, streamName, ct);

        config.ShouldNotBeNull();
        config!.RetentionPolicy.ShouldBe("Limits");
        config.StorageType.ShouldBe("Memory");
    }

    [Fact]
    public async Task DeleteStreamAsync_ShouldRemoveStream()
    {
        var ct = TestContext.Current.CancellationToken;
        var readAdapter = CreateReadAdapter();
        var writeAdapter = CreateWriteAdapter();
        var streamName = $"test-{Guid.NewGuid():N}"[..20];
        await writeAdapter.CreateStreamAsync(new CreateStreamSpec
        {
            EnvironmentId = EnvironmentId,
            Name = streamName,
            Subjects = [$"{streamName}.>"]
        }, ct);

        await writeAdapter.DeleteStreamAsync(EnvironmentId, streamName, ct);

        var info = await readAdapter.GetStreamAsync(EnvironmentId, streamName, ct);
        info.ShouldBeNull();
    }

    [Fact]
    public async Task CreateConsumer_ThenListConsumers_ShouldContainConsumer()
    {
        var ct = TestContext.Current.CancellationToken;
        var readAdapter = CreateReadAdapter();
        var writeAdapter = CreateWriteAdapter();
        var streamName = $"test-{Guid.NewGuid():N}"[..20];
        var consumerName = "test-consumer";

        await writeAdapter.CreateStreamAsync(new CreateStreamSpec
        {
            EnvironmentId = EnvironmentId,
            Name = streamName,
            Subjects = [$"{streamName}.>"]
        }, ct);

        await writeAdapter.CreateConsumerAsync(new CreateConsumerSpec
        {
            EnvironmentId = EnvironmentId,
            StreamName = streamName,
            Name = consumerName,
            DeliverPolicy = "All",
            AckPolicy = "Explicit"
        }, ct);

        var consumers = await readAdapter.ListConsumersAsync(EnvironmentId, streamName, ct);

        consumers.ShouldContain(c => c.Name == consumerName);
    }

    [Fact]
    public async Task DeleteConsumerAsync_ShouldRemoveConsumer()
    {
        var ct = TestContext.Current.CancellationToken;
        var readAdapter = CreateReadAdapter();
        var writeAdapter = CreateWriteAdapter();
        var streamName = $"test-{Guid.NewGuid():N}"[..20];
        var consumerName = "test-consumer";

        await writeAdapter.CreateStreamAsync(new CreateStreamSpec
        {
            EnvironmentId = EnvironmentId,
            Name = streamName,
            Subjects = [$"{streamName}.>"]
        }, ct);

        await writeAdapter.CreateConsumerAsync(new CreateConsumerSpec
        {
            EnvironmentId = EnvironmentId,
            StreamName = streamName,
            Name = consumerName,
            DeliverPolicy = "All",
            AckPolicy = "Explicit"
        }, ct);

        await writeAdapter.DeleteConsumerAsync(EnvironmentId, streamName, consumerName, ct);

        var consumers = await readAdapter.ListConsumersAsync(EnvironmentId, streamName, ct);
        consumers.ShouldNotContain(c => c.Name == consumerName);
    }
}
