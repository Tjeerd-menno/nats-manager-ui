using NatsManager.Domain.Modules.Common.Errors;
using NatsManager.Infrastructure.Nats;
using NatsManager.Integration.Tests.Infrastructure;

namespace NatsManager.Integration.Tests.Nats;

public sealed class ObjectStoreAdapterTests(NatsFixture fixture) : NatsIntegrationTestBase(fixture)
{
    private ObjectStoreAdapter CreateAdapter() => new(ConnectionFactory, NullLogger<ObjectStoreAdapter>());

    [Fact]
    public async Task CreateBucket_ThenListBuckets_ShouldContainBucket()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test{Guid.NewGuid():N}"[..16];

        await adapter.CreateBucketAsync(EnvironmentId, bucketName, "test bucket", null, null, ct);

        var buckets = await adapter.ListBucketsAsync(EnvironmentId, ct);

        buckets.ShouldContain(b => b.BucketName == bucketName);
    }

    [Fact]
    public async Task GetBucketAsync_WithExistingBucket_ShouldReturnInfo()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test{Guid.NewGuid():N}"[..16];
        await adapter.CreateBucketAsync(EnvironmentId, bucketName, "desc", null, null, ct);

        var info = await adapter.GetBucketAsync(EnvironmentId, bucketName, ct);

        info.ShouldNotBeNull();
        info!.BucketName.ShouldBe(bucketName);
        info.Description.ShouldBe("desc");
    }

    [Fact]
    public async Task GetBucketAsync_WithNonExistentBucket_ShouldReturnNull()
    {
        var adapter = CreateAdapter();

        var result = await adapter.GetBucketAsync(EnvironmentId, "nonexistent-bucket", TestContext.Current.CancellationToken);

        result.ShouldBeNull();
    }

    [Fact]
    public async Task UploadObject_ThenDownload_ShouldReturnSameData()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test{Guid.NewGuid():N}"[..16];
        await adapter.CreateBucketAsync(EnvironmentId, bucketName, null, null, null, ct);

        var data = "Hello, Object Store!"u8.ToArray();
        await adapter.UploadObjectAsync(EnvironmentId, bucketName, "greeting.txt", data, "text/plain", ct);

        var downloaded = await adapter.DownloadObjectAsync(EnvironmentId, bucketName, "greeting.txt", ct);

        downloaded.ShouldBe(data);
    }

    [Fact]
    public async Task ListObjectsAsync_ShouldReturnUploadedObjects()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test{Guid.NewGuid():N}"[..16];
        await adapter.CreateBucketAsync(EnvironmentId, bucketName, null, null, null, ct);
        await adapter.UploadObjectAsync(EnvironmentId, bucketName, "file1.txt", "one"u8.ToArray(), null, ct);
        await adapter.UploadObjectAsync(EnvironmentId, bucketName, "file2.txt", "two"u8.ToArray(), null, ct);

        var objects = await adapter.ListObjectsAsync(EnvironmentId, bucketName, ct);

        objects.Count.ShouldBe(2);
        objects.Select(o => o.Name).ShouldContain("file1.txt");
        objects.Select(o => o.Name).ShouldContain("file2.txt");
    }

    [Fact]
    public async Task ListObjectsAsync_WithNonExistentBucket_ShouldReturnNull()
    {
        var adapter = CreateAdapter();

        var objects = await adapter.ListObjectsAsync(EnvironmentId, "nonexistent-bucket", TestContext.Current.CancellationToken);

        objects.ShouldBeNull();
    }

    [Fact]
    public async Task UploadObjectAsync_WithNonExistentBucket_ShouldThrowNotFound()
    {
        var adapter = CreateAdapter();

        var error = await Should.ThrowAsync<NotFoundException>(() => adapter.UploadObjectAsync(
            EnvironmentId, "nonexistent-bucket", "file.txt", "one"u8.ToArray(), null, TestContext.Current.CancellationToken));

        error.ResourceType.ShouldBe("ObjectBucket");
        error.ResourceId.ShouldBe("nonexistent-bucket");
    }

    [Fact]
    public async Task DeleteObjectAsync_WithNonExistentBucket_ShouldThrowNotFound()
    {
        var adapter = CreateAdapter();

        var error = await Should.ThrowAsync<NotFoundException>(() => adapter.DeleteObjectAsync(
            EnvironmentId, "nonexistent-bucket", "file.txt", TestContext.Current.CancellationToken));

        error.ResourceType.ShouldBe("ObjectBucket");
        error.ResourceId.ShouldBe("nonexistent-bucket");
    }

    [Fact]
    public async Task GetObjectInfoAsync_ShouldReturnMetadata()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test{Guid.NewGuid():N}"[..16];
        await adapter.CreateBucketAsync(EnvironmentId, bucketName, null, null, null, ct);
        await adapter.UploadObjectAsync(EnvironmentId, bucketName, "info-test.bin", new byte[] { 1, 2, 3, 4 }, null, ct);

        var info = await adapter.GetObjectInfoAsync(EnvironmentId, bucketName, "info-test.bin", ct);

        info.ShouldNotBeNull();
        info!.Name.ShouldBe("info-test.bin");
        info.Size.ShouldBe(4);
    }

    [Fact]
    public async Task DeleteObjectAsync_ShouldRemoveObject()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test{Guid.NewGuid():N}"[..16];
        await adapter.CreateBucketAsync(EnvironmentId, bucketName, null, null, null, ct);
        await adapter.UploadObjectAsync(EnvironmentId, bucketName, "to-delete.txt", "bye"u8.ToArray(), null, ct);

        await adapter.DeleteObjectAsync(EnvironmentId, bucketName, "to-delete.txt", ct);

        var info = await adapter.GetObjectInfoAsync(EnvironmentId, bucketName, "to-delete.txt", ct);
        info.ShouldBeNull();
        (await adapter.DownloadObjectAsync(EnvironmentId, bucketName, "to-delete.txt", ct)).ShouldBeNull();
    }

    [Fact]
    public async Task DeleteBucketAsync_ShouldRemoveBucket()
    {
        var ct = TestContext.Current.CancellationToken;
        var adapter = CreateAdapter();
        var bucketName = $"test{Guid.NewGuid():N}"[..16];
        await adapter.CreateBucketAsync(EnvironmentId, bucketName, null, null, null, ct);

        await adapter.DeleteBucketAsync(EnvironmentId, bucketName, ct);

        var info = await adapter.GetBucketAsync(EnvironmentId, bucketName, ct);
        info.ShouldBeNull();
    }
}
