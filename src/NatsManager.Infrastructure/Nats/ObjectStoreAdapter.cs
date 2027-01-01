using Microsoft.Extensions.Logging;
using NATS.Client.Core;
using NATS.Client.JetStream;
using NATS.Client.ObjectStore;
using NATS.Client.ObjectStore.Models;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Application.Modules.ObjectStore.Models;
using NatsManager.Application.Modules.ObjectStore.Ports;
using NatsManager.Domain.Modules.Common.Errors;

namespace NatsManager.Infrastructure.Nats;

public sealed partial class ObjectStoreAdapter(
    INatsConnectionFactory connectionFactory,
    ILogger<ObjectStoreAdapter> logger) : IObjectStoreAdapter
{
    private static readonly TimeSpan ListObjectsTimeout = TimeSpan.FromSeconds(5);

    public async Task<IReadOnlyList<ObjectBucketInfo>> ListBucketsAsync(Guid environmentId, CancellationToken cancellationToken = default)
    {
        var connection = (NatsConnection)await connectionFactory.GetConnectionAsync(environmentId, cancellationToken);
        var jsContext = new NatsJSContext(connection);
        var buckets = new List<ObjectBucketInfo>();

        await foreach (var name in jsContext.ListStreamNamesAsync(cancellationToken: cancellationToken))
        {
            if (!name.StartsWith("OBJ_", StringComparison.Ordinal))
                continue;

            var bucketName = name[4..];
            try
            {
                var context = new NatsObjContext(jsContext);
                var store = await context.GetObjectStoreAsync(bucketName, cancellationToken);
                buckets.Add(await ReadBucketInfoAsync(store, cancellationToken));
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // A single unreadable bucket must not blank the whole listing, but it is
                // not nothing either — the UI would otherwise show the bucket as absent.
                LogBucketStatusUnavailable(bucketName, environmentId, ex);
            }
        }

        return buckets;
    }

    public async Task<ObjectBucketInfo?> GetBucketAsync(Guid environmentId, string bucketName, CancellationToken cancellationToken = default)
    {
        try
        {
            var context = await GetObjContextAsync(environmentId, cancellationToken);
            var store = await context.GetObjectStoreAsync(bucketName, cancellationToken);
            return await ReadBucketInfoAsync(store, cancellationToken);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            LogBucketStatusUnavailable(bucketName, environmentId, ex);
            return null;
        }
    }

    public async Task CreateBucketAsync(Guid environmentId, string bucketName, string? description, long? maxBucketSize, long? maxChunkSize, CancellationToken cancellationToken = default)
    {
        if (maxChunkSize.HasValue)
        {
            throw new NotSupportedException("MaxChunkSize is not supported when creating an object store bucket.");
        }

        var context = await GetObjContextAsync(environmentId, cancellationToken);
        var config = new NatsObjConfig(bucketName)
        {
            Description = description,
            MaxBytes = maxBucketSize ?? -1,
        };

        try
        {
            await context.CreateObjectStoreAsync(config, cancellationToken);
        }
        catch (NatsJSApiException ex) when (ex.Error.Description?.Contains("already in use", StringComparison.OrdinalIgnoreCase) == true)
        {
            throw new ConflictException($"Object store bucket '{bucketName}' already exists.");
        }

        LogBucketCreated(bucketName, environmentId);
    }

    public async Task DeleteBucketAsync(Guid environmentId, string bucketName, CancellationToken cancellationToken = default)
    {
        var context = await GetObjContextAsync(environmentId, cancellationToken);
        await context.DeleteObjectStore(bucketName, cancellationToken);
        LogBucketDeleted(bucketName, environmentId);
    }

    public async Task<IReadOnlyList<ObjectInfo>?> ListObjectsAsync(Guid environmentId, string bucketName, CancellationToken cancellationToken = default)
    {
        var store = await FindStoreAsync(environmentId, bucketName, cancellationToken);
        if (store is null) return null;

        var objects = new List<ObjectInfo>();

        using var timeoutCts = new CancellationTokenSource(ListObjectsTimeout);
        using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, timeoutCts.Token);

        try
        {
            await foreach (var info in store.ListAsync(cancellationToken: linkedCts.Token))
            {
                objects.Add(MapObjectInfo(info));
            }
        }
        catch (OperationCanceledException) when (timeoutCts.IsCancellationRequested && !cancellationToken.IsCancellationRequested)
        {
            LogListingTimeout(bucketName, environmentId, objects.Count);
        }

        return objects;
    }

    public Task<ObjectInfo?> GetObjectInfoAsync(Guid environmentId, string bucketName, string objectName, CancellationToken cancellationToken = default) =>
        ReadObjectAsync(environmentId, bucketName, objectName,
            async store => MapObjectInfo(await store.GetInfoAsync(objectName, cancellationToken: cancellationToken)), cancellationToken);

    public Task<byte[]?> DownloadObjectAsync(Guid environmentId, string bucketName, string objectName, CancellationToken cancellationToken = default) =>
        ReadObjectAsync(environmentId, bucketName, objectName,
            store => store.GetBytesAsync(objectName, cancellationToken), cancellationToken);

    private async Task<T?> ReadObjectAsync<T>(Guid environmentId, string bucketName, string objectName,
        Func<INatsObjStore, ValueTask<T>> read, CancellationToken cancellationToken) where T : class
    {
        try
        {
            var context = await GetObjContextAsync(environmentId, cancellationToken);
            var store = await context.GetObjectStoreAsync(bucketName, cancellationToken);
            return await read(store);
        }
        catch (Exception ex) when (ex is NatsObjNotFoundException or NatsJSApiException { Error.Code: 404 })
        {
            return null;
        }
        catch (Exception ex) when (ex is NatsException or TimeoutException or IOException)
        {
            LogObjectReadFailed(objectName, bucketName, environmentId, ex);
            throw new ConnectionException(environmentId.ToString(), "Could not read from the object store.");
        }
    }

    public async Task<bool> UploadObjectAsync(Guid environmentId, string bucketName, string objectName, byte[] data, string? contentType, CancellationToken cancellationToken = default)
    {
        var store = await FindStoreAsync(environmentId, bucketName, cancellationToken);
        if (store is null) return false;

        using var ms = new MemoryStream(data);
        var meta = new ObjectMetadata { Name = objectName };
        if (contentType is not null)
        {
            meta.Headers = new Dictionary<string, string[]> { ["Content-Type"] = [contentType] };
        }
        await store.PutAsync(meta, ms, cancellationToken: cancellationToken);
        LogObjectUploaded(objectName, bucketName, environmentId);
        return true;
    }

    public async Task<bool> DeleteObjectAsync(Guid environmentId, string bucketName, string objectName, CancellationToken cancellationToken = default)
    {
        var store = await FindStoreAsync(environmentId, bucketName, cancellationToken);
        if (store is null) return false;

        await store.DeleteAsync(objectName, cancellationToken);
        LogObjectDeleted(objectName, bucketName, environmentId);
        return true;
    }

    private async Task<INatsObjStore?> FindStoreAsync(Guid environmentId, string bucketName, CancellationToken cancellationToken)
    {
        var context = await GetObjContextAsync(environmentId, cancellationToken);
        try
        {
            return await context.GetObjectStoreAsync(bucketName, cancellationToken);
        }
        catch (NatsJSApiException ex) when (ex.Error.Code == 404)
        {
            return null;
        }
    }

    private static async Task<ObjectBucketInfo> ReadBucketInfoAsync(INatsObjStore store, CancellationToken cancellationToken)
    {
        var status = await store.GetStatusAsync(cancellationToken);
        // Stream messages include chunks and deletion markers. Count only live object metadata.
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(ListObjectsTimeout);
        try
        {
            var count = status.Info.State.Messages == 0
                ? 0
                : await store.ListAsync(new NatsObjListOpts { ShowDeleted = true }, timeout.Token)
                    .LongCountAsync(info => !info.Deleted, timeout.Token);
            timeout.Token.ThrowIfCancellationRequested();
            return new ObjectBucketInfo(status.Bucket, count, status.Info.State.Bytes, status.Info.Config.Description);
        }
        catch (OperationCanceledException ex) when (timeout.IsCancellationRequested && !cancellationToken.IsCancellationRequested)
        {
            throw new TimeoutException("Timed out counting objects in the bucket.", ex);
        }
    }

    private async Task<INatsObjContext> GetObjContextAsync(Guid environmentId, CancellationToken cancellationToken)
    {
        var connection = (NatsConnection)await connectionFactory.GetConnectionAsync(environmentId, cancellationToken);
        var jsContext = new NatsJSContext(connection);
        return new NatsObjContext(jsContext);
    }

    private static ObjectInfo MapObjectInfo(ObjectMetadata info) =>
        new(
            Name: info.Name,
            Size: (long)info.Size,
            Description: info.Description,
            ContentType: info.Headers?.TryGetValue("Content-Type", out var ct) == true ? string.Join(", ", ct) : null,
            LastModified: info.MTime != default ? info.MTime : null,
            Chunks: (int)info.Chunks,
            Digest: info.Digest);

    [LoggerMessage(Level = LogLevel.Information, Message = "Created object bucket {BucketName} in environment {EnvironmentId}")]
    private partial void LogBucketCreated(string bucketName, Guid environmentId);

    [LoggerMessage(Level = LogLevel.Information, Message = "Deleted object bucket {BucketName} from environment {EnvironmentId}")]
    private partial void LogBucketDeleted(string bucketName, Guid environmentId);

    [LoggerMessage(Level = LogLevel.Information, Message = "Uploaded object {ObjectName} to bucket {BucketName} in environment {EnvironmentId}")]
    private partial void LogObjectUploaded(string objectName, string bucketName, Guid environmentId);

    [LoggerMessage(Level = LogLevel.Information, Message = "Deleted object {ObjectName} from bucket {BucketName} in environment {EnvironmentId}")]
    private partial void LogObjectDeleted(string objectName, string bucketName, Guid environmentId);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Listing object bucket {BucketName} in environment {EnvironmentId} timed out after {Count} objects")]
    private partial void LogListingTimeout(string bucketName, Guid environmentId, int count);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Could not read status for object bucket {BucketName} in environment {EnvironmentId}")]
    private partial void LogBucketStatusUnavailable(string bucketName, Guid environmentId, Exception exception);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Could not read object {ObjectName} in bucket {BucketName} in environment {EnvironmentId}")]
    private partial void LogObjectReadFailed(string objectName, string bucketName, Guid environmentId, Exception exception);
}
