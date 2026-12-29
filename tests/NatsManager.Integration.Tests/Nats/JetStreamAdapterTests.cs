using NATS.Client.Core;
using NATS.Client.JetStream;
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
    public async Task UpdateStreamAsync_ShouldApplyLimitsAndRetainStorageType()
    {
        var ct = TestContext.Current.CancellationToken;
        var writer = CreateWriteAdapter();
        var name = $"test-{Guid.NewGuid():N}";
        await writer.CreateStreamAsync(new CreateStreamSpec
        {
            EnvironmentId = EnvironmentId,
            Name = name,
            Subjects = [$"{name}.old"],
            StorageType = "Memory"
        }, ct);

        await writer.UpdateStreamAsync(new UpdateStreamSpec
        {
            EnvironmentId = EnvironmentId,
            Name = name,
            Subjects = [$"{name}.new"],
            Description = "Updated",
            MaxMessages = 20,
            MaxBytes = 8192
        }, ct);

        var config = await CreateReadAdapter().GetStreamConfigAsync(EnvironmentId, name, ct);
        await writer.DeleteStreamAsync(EnvironmentId, name, ct);

        config.ShouldNotBeNull();
        config.Description.ShouldBe("Updated");
        config.Subjects.ShouldBe([$"{name}.new"]);
        config.MaxMessages.ShouldBe(20);
        config.MaxBytes.ShouldBe(8192);
        config.StorageType.ShouldBe("Memory");
    }

    [Fact]
    public async Task GetStreamMessagesAsync_ShouldReadFromSequenceAndReturnEmptyAfterPurge()
    {
        var ct = TestContext.Current.CancellationToken;
        var reader = CreateReadAdapter();
        var writer = CreateWriteAdapter();
        var name = $"test-{Guid.NewGuid():N}";
        var subject = $"{name}.orders";
        await writer.CreateStreamAsync(new CreateStreamSpec
        {
            EnvironmentId = EnvironmentId,
            Name = name,
            Subjects = [subject]
        }, ct);
        var connection = (NatsConnection)await ConnectionFactory.GetConnectionAsync(EnvironmentId, ct);
        var js = new NatsJSContext(connection);
        await js.PublishAsync(subject, "first"u8.ToArray(), cancellationToken: ct);
        var headers = new NatsHeaders { ["X-Order"] = "42" };
        await js.PublishAsync(subject, "café"u8.ToArray(), headers: headers, cancellationToken: ct);

        var firstPage = await reader.GetStreamMessagesAsync(EnvironmentId, name, null, 1, ct);
        var secondPage = await reader.GetStreamMessagesAsync(EnvironmentId, name, 2, 1, ct);
        await writer.PurgeStreamAsync(EnvironmentId, name, ct);
        var afterPurge = await reader.GetStreamMessagesAsync(EnvironmentId, name, null, 1, ct);
        await writer.DeleteStreamAsync(EnvironmentId, name, ct);

        firstPage.ShouldHaveSingleItem().Data.ShouldBe("first");
        var message = secondPage.ShouldHaveSingleItem();
        message.Sequence.ShouldBe(2);
        message.Subject.ShouldBe(subject);
        message.Headers["X-Order"].ShouldBe("42");
        message.Data.ShouldBe("café");
        message.Size.ShouldBe(5);
        afterPurge.ShouldBeEmpty();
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
        (await readAdapter.GetStreamConfigAsync(EnvironmentId, streamName, ct)).ShouldBeNull();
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

        var consumer = await readAdapter.GetConsumerAsync(EnvironmentId, streamName, consumerName, ct);
        consumer.ShouldNotBeNull();
        consumer.Name.ShouldBe(consumerName);
        consumer.StreamName.ShouldBe(streamName);

        await writeAdapter.DeleteConsumerAsync(EnvironmentId, streamName, consumerName, ct);

        (await readAdapter.GetConsumerAsync(EnvironmentId, streamName, consumerName, ct)).ShouldBeNull();

        var consumers = await readAdapter.ListConsumersAsync(EnvironmentId, streamName, ct);
        consumers.ShouldNotContain(c => c.Name == consumerName);
    }
}
