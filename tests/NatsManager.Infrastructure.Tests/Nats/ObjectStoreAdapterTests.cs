using Microsoft.Extensions.Logging.Abstractions;
using NATS.Client.ObjectStore;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Domain.Modules.Common.Errors;
using NatsManager.Domain.Modules.Common;
using NatsManager.Infrastructure.Nats;
using Shouldly;

namespace NatsManager.Infrastructure.Tests.Nats;

public sealed class ObjectStoreAdapterTests
{
    [Fact]
    public async Task CreateBucketAsync_WithMaxChunkSize_RejectsBeforeConnecting()
    {
        var adapter = new ObjectStoreAdapter(new UnexpectedConnectionFactory(), NullLogger<ObjectStoreAdapter>.Instance);

        var error = await Should.ThrowAsync<NotSupportedException>(() =>
            adapter.CreateBucketAsync(Guid.NewGuid(), "assets", null, null, 256, TestContext.Current.CancellationToken));

        error.Message.ShouldContain("MaxChunkSize");
    }

    [Fact]
    public async Task GetObjectInfoAsync_WhenUpstreamFails_ShouldReportConnectionFailure()
    {
        var adapter = new ObjectStoreAdapter(new UnexpectedConnectionFactory(new NatsObjException("private details")), NullLogger<ObjectStoreAdapter>.Instance);

        var error = await Should.ThrowAsync<ConnectionException>(() =>
            adapter.GetObjectInfoAsync(Guid.NewGuid(), "assets", "report", TestContext.Current.CancellationToken));

        error.Message.ShouldNotContain("private details");
    }

    [Fact]
    public async Task DownloadObjectAsync_WhenUpstreamFails_ShouldReportConnectionFailure()
    {
        var adapter = new ObjectStoreAdapter(new UnexpectedConnectionFactory(new TimeoutException()), NullLogger<ObjectStoreAdapter>.Instance);

        await Should.ThrowAsync<ConnectionException>(() =>
            adapter.DownloadObjectAsync(Guid.NewGuid(), "assets", "report", TestContext.Current.CancellationToken));
    }

    private sealed class UnexpectedConnectionFactory(Exception? failure = null) : INatsConnectionFactory
    {
        public Task<object> GetConnectionAsync(Guid environmentId, CancellationToken cancellationToken) =>
            throw failure ?? new InvalidOperationException("Unexpected connection attempt.");

        public Task<ConnectionStatus> TestConnectionAsync(string serverUrl, CancellationToken cancellationToken) =>
            throw new InvalidOperationException();

        public Task RemoveConnectionAsync(Guid environmentId, CancellationToken cancellationToken) =>
            throw new InvalidOperationException();
    }
}
