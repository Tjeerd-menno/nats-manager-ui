using System.Text;
using NatsManager.Infrastructure.Nats;
using NatsManager.Integration.Tests.Infrastructure;

namespace NatsManager.Integration.Tests.Nats;

public sealed class KvStoreAdapterTests(NatsFixture fixture) : NatsIntegrationTestBase(fixture)
{
    private KvStoreAdapter CreateAdapter() => new(ConnectionFactory, NullLogger<KvStoreAdapter>());

    [Fact]
    public async Task CreateBucket_ThenGetBucket_ShouldReturnBucket()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test_{Guid.NewGuid():N}"[..20];

        await adapter.CreateBucketAsync(EnvironmentId, bucketName, history: 5, maxBytes: -1, maxValueSize: -1, ttl: null, cancellationToken: ct);

        var bucket = await adapter.GetBucketAsync(EnvironmentId, bucketName, ct);

        bucket.ShouldNotBeNull();
        bucket!.BucketName.ShouldBe(bucketName);
    }

    [Fact]
    public async Task GetBucketAsync_WithExistingBucket_ShouldReturnInfo()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test-{Guid.NewGuid():N}"[..20];
        await adapter.CreateBucketAsync(EnvironmentId, bucketName, 5, -1, -1, null, ct);

        var info = await adapter.GetBucketAsync(EnvironmentId, bucketName, ct);

        info.ShouldNotBeNull();
        info!.BucketName.ShouldBe(bucketName);
        info.History.ShouldBe(5);
    }

    [Fact]
    public async Task GetBucketAsync_WithNonExistentBucket_ShouldReturnNull()
    {
        var adapter = CreateAdapter();

        var result = await adapter.GetBucketAsync(EnvironmentId, "nonexistent-bucket", TestContext.Current.CancellationToken);

        result.ShouldBeNull();
    }

    [Fact]
    public async Task PutKey_ThenGetKey_ShouldReturnStoredValue()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test-{Guid.NewGuid():N}"[..20];
        await adapter.CreateBucketAsync(EnvironmentId, bucketName, 5, -1, -1, null, ct);

        var value = Encoding.UTF8.GetBytes("test-λ-🚀");
        var revision = await adapter.PutKeyAsync(EnvironmentId, bucketName, "my-key", value, null, ct);

        revision.ShouldBeGreaterThan(0);

        var entry = await adapter.GetKeyAsync(EnvironmentId, bucketName, "my-key", ct);

        entry.ShouldNotBeNull();
        entry!.Key.ShouldBe("my-key");
        entry.Value.ShouldBe(Convert.ToBase64String(value));
        entry.Revision.ShouldBe(revision);
    }

    [Fact]
    public async Task GetKeyAsync_WithNonExistentKey_ShouldReturnNull()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test-{Guid.NewGuid():N}"[..20];
        await adapter.CreateBucketAsync(EnvironmentId, bucketName, 5, -1, -1, null, ct);

        var result = await adapter.GetKeyAsync(EnvironmentId, bucketName, "nonexistent-key", ct);

        result.ShouldBeNull();
    }

    [Fact]
    public async Task ListKeysAsync_ShouldReturnStoredKeys()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test-{Guid.NewGuid():N}"[..20];
        await adapter.CreateBucketAsync(EnvironmentId, bucketName, 5, -1, -1, null, ct);
        await adapter.PutKeyAsync(EnvironmentId, bucketName, "key-a", "a"u8.ToArray(), null, ct);
        await adapter.PutKeyAsync(EnvironmentId, bucketName, "key-b", "b"u8.ToArray(), null, ct);

        var keys = await adapter.ListKeysAsync(EnvironmentId, bucketName, null, ct);

        keys.Count().ShouldBe(2);
        keys.Select(k => k.Key).ShouldContain("key-a");
        keys.Select(k => k.Key).ShouldContain("key-b");
    }

    [Fact]
    public async Task ListKeysAsync_WithSearch_ShouldFilterKeys()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test-{Guid.NewGuid():N}"[..20];
        await adapter.CreateBucketAsync(EnvironmentId, bucketName, 5, -1, -1, null, ct);
        await adapter.PutKeyAsync(EnvironmentId, bucketName, "user.name", "alice"u8.ToArray(), null, ct);
        await adapter.PutKeyAsync(EnvironmentId, bucketName, "config.db", "sqlite"u8.ToArray(), null, ct);

        var keys = await adapter.ListKeysAsync(EnvironmentId, bucketName, "user", ct);

        keys.Select(k => k.Key).ShouldBe(new[] { "user.name" });
    }

    [Fact]
    public async Task DeleteKeyAsync_ShouldRemoveKey()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test-{Guid.NewGuid():N}"[..20];
        await adapter.CreateBucketAsync(EnvironmentId, bucketName, 5, -1, -1, null, ct);
        await adapter.PutKeyAsync(EnvironmentId, bucketName, "to-delete", "val"u8.ToArray(), null, ct);

        await adapter.DeleteKeyAsync(EnvironmentId, bucketName, "to-delete", ct);

        var entry = await adapter.GetKeyAsync(EnvironmentId, bucketName, "to-delete", ct);
        entry.ShouldBeNull();
    }

    [Fact]
    public async Task GetKeyHistoryAsync_ShouldReturnRevisions()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test-{Guid.NewGuid():N}"[..20];
        await adapter.CreateBucketAsync(EnvironmentId, bucketName, 10, -1, -1, null, ct);
        await adapter.PutKeyAsync(EnvironmentId, bucketName, "versioned", "v1"u8.ToArray(), null, ct);
        await adapter.PutKeyAsync(EnvironmentId, bucketName, "versioned", "v2"u8.ToArray(), null, ct);
        await adapter.PutKeyAsync(EnvironmentId, bucketName, "versioned", "v3"u8.ToArray(), null, ct);

        var history = await adapter.GetKeyHistoryAsync(EnvironmentId, bucketName, "versioned", ct);

        history.Count().ShouldBe(3);
        history.Select(h => h.Revision).ToList().ShouldBe(history.Select(h => h.Revision).OrderBy(r => r).ToList());
    }

    [Fact]
    public async Task DeleteBucketAsync_ShouldRemoveBucket()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test-{Guid.NewGuid():N}"[..20];
        await adapter.CreateBucketAsync(EnvironmentId, bucketName, 5, -1, -1, null, ct);

        await adapter.DeleteBucketAsync(EnvironmentId, bucketName, ct);

        var info = await adapter.GetBucketAsync(EnvironmentId, bucketName, ct);
        info.ShouldBeNull();
    }
}
