using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Application.Modules.ObjectStore.Models;
using NatsManager.Application.Modules.ObjectStore.Ports;
using NatsManager.Domain.Modules.Auth;
using NatsManager.Domain.Modules.Common.Errors;
using NatsManager.Infrastructure.Nats;
using NatsManager.Infrastructure.Persistence;
using NatsManager.Web.Configuration;
using NSubstitute;
using Shouldly;
using Environment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Web.Tests.Endpoints;

public sealed class ObjectStoreEndpointTests : IClassFixture<NatsManagerWebAppFactory>
{
    private readonly HttpClient _client;
    private readonly NatsManagerWebAppFactory _factory;

    public ObjectStoreEndpointTests(NatsManagerWebAppFactory factory)
    {
        _factory = factory;
        _client = factory.CreateClient();
        factory.ObjectStoreAdapter.ClearReceivedCalls();
    }

    [Fact]
    public async Task GetBuckets_ShouldReturn200()
    {
        var envId = Guid.NewGuid();
        _factory.ObjectStoreAdapter.ListBucketsAsync(envId, Arg.Any<CancellationToken>())
            .Returns(new List<ObjectBucketInfo>());

        var response = await _client.GetAsync(
            $"/api/environments/{envId}/objectstore/buckets",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task GetBucketDetail_WhenNotFound_ShouldReturn404()
    {
        var envId = Guid.NewGuid();
        _factory.ObjectStoreAdapter.GetBucketAsync(envId, "missing", Arg.Any<CancellationToken>())
            .Returns((ObjectBucketInfo?)null);

        var response = await _client.GetAsync(
            $"/api/environments/{envId}/objectstore/buckets/missing",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task GetObjects_WhenBucketNotFound_ShouldReturn404Problem()
    {
        var envId = Guid.NewGuid();
        _factory.ObjectStoreAdapter.ListObjectsAsync(envId, "missing", Arg.Any<CancellationToken>())
            .Returns((IReadOnlyList<ObjectInfo>?)null);

        using var response = await _client.GetAsync(
            $"/api/environments/{envId}/objectstore/buckets/missing/objects",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        response.Content.Headers.ContentType?.MediaType.ShouldBe("application/problem+json");
    }

    [Fact]
    public async Task DownloadObject_WhenAuthenticatedWithoutOperatorAccess_ShouldReturn403()
    {
        var envId = Guid.NewGuid();
        using var client = _factory.CreateAuthenticatedClient(Role.PredefinedNames.Auditor);

        var response = await client.GetAsync(
            $"/api/environments/{envId}/objectstore/buckets/bucket/objects/secret.bin/download",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        await _factory.ObjectStoreAdapter.DidNotReceiveWithAnyArgs().DownloadObjectAsync(
            default,
            string.Empty,
            string.Empty,
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetObjectDetail_WhenAuthenticatedWithoutOperatorAccess_ShouldReturn403()
    {
        var envId = Guid.NewGuid();
        using var client = _factory.CreateAuthenticatedClient(Role.PredefinedNames.Auditor);
        _factory.ObjectStoreAdapter.ClearReceivedCalls();

        var response = await client.GetAsync(
            $"/api/environments/{envId}/objectstore/buckets/bucket/objects/secret.bin",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        await _factory.ObjectStoreAdapter.DidNotReceiveWithAnyArgs().GetObjectInfoAsync(
            default,
            string.Empty,
            string.Empty,
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task DeleteBucket_WithoutConfirmHeader_ShouldReturn400()
    {
        var envId = Guid.NewGuid();
        var response = await _client.DeleteAsync(
            $"/api/environments/{envId}/objectstore/buckets/test",
            TestContext.Current.CancellationToken);

        await response.ShouldBeConfirmationValidationProblem();
    }

    [Theory]
    [InlineData("")]
    [InlineData("/download")]
    public async Task ReadObject_WhenEnvironmentDisabled_ShouldReturn409(string suffix)
    {
        var ct = TestContext.Current.CancellationToken;
        await using var factory = new NatsManagerWebAppFactory();
        await using var app = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
        {
            services.AddSingleton<INatsConnectionFactory, NatsConnectionFactory>();
            services.AddSingleton<IObjectStoreAdapter, ObjectStoreAdapter>();
        }));
        using var client = app.CreateClient();
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var environment = Environment.Create("Archive", "nats://localhost:4222");
        environment.Disable();
        db.Environments.Add(environment);
        await db.SaveChangesAsync(ct);

        using var response = await client.GetAsync(
            $"/api/environments/{environment.Id}/objectstore/buckets/assets/objects/info.txt{suffix}", ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        response.Content.Headers.ContentType?.MediaType.ShouldBe("application/problem+json");
        var problem = await response.Content.ReadFromJsonAsync<ProblemDetails>(ct);
        problem.ShouldNotBeNull().Detail.ShouldNotBeNull().ShouldContain("disabled", Case.Insensitive);
        problem.Extensions["errorCode"]?.ToString().ShouldBe("CONFLICT");
    }

    [Fact]
    public async Task DownloadObject_WhenNotFound_ShouldReturn404()
    {
        var envId = Guid.NewGuid();
        _factory.ObjectStoreAdapter.GetObjectInfoAsync(envId, "bucket", "missing", Arg.Any<CancellationToken>())
            .Returns((ObjectInfo?)null);

        using var response = await _client.GetAsync(
            $"/api/environments/{envId}/objectstore/buckets/bucket/objects/missing/download",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        await _factory.ObjectStoreAdapter.DidNotReceive().DownloadObjectAsync(
            envId, "bucket", "missing", Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task DownloadObject_ShouldReturnBinaryAttachmentWithOriginalName()
    {
        var envId = Guid.NewGuid();
        const string name = "report#2%23.bin";
        byte[] content = [0, 1, 255];
        _factory.ObjectStoreAdapter.GetObjectInfoAsync(envId, "bucket", name, Arg.Any<CancellationToken>())
            .Returns(new ObjectInfo(name, content.Length, null, null, null, 1, null));
        _factory.ObjectStoreAdapter.DownloadObjectAsync(envId, "bucket", name, Arg.Any<CancellationToken>())
            .Returns(content);

        using var response = await _client.GetAsync(
            $"/api/environments/{envId}/objectstore/buckets/bucket/objects/{Uri.EscapeDataString(name)}/download",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        response.Content.Headers.ContentType?.MediaType.ShouldBe("application/octet-stream");
        response.Content.Headers.ContentDisposition?.DispositionType.ShouldBe("attachment");
        response.Content.Headers.ContentDisposition?.FileNameStar.ShouldBe(name);
        (await response.Content.ReadAsByteArrayAsync(TestContext.Current.CancellationToken)).ShouldBe(content);
    }

    [Fact]
    public async Task DownloadObject_WhenRemovedAfterMetadataCheck_ShouldReturn404()
    {
        var envId = Guid.NewGuid();
        _factory.ObjectStoreAdapter.GetObjectInfoAsync(envId, "bucket", "removed", Arg.Any<CancellationToken>())
            .Returns(new ObjectInfo("removed", 12, null, null, null, 1, null));
        _factory.ObjectStoreAdapter.DownloadObjectAsync(envId, "bucket", "removed", Arg.Any<CancellationToken>())
            .Returns((byte[]?)null);

        using var response = await _client.GetAsync(
            $"/api/environments/{envId}/objectstore/buckets/bucket/objects/removed/download",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task DownloadObject_WhenTransferFails_ShouldReturn502()
    {
        var envId = Guid.NewGuid();
        _factory.ObjectStoreAdapter.GetObjectInfoAsync(envId, "bucket", "report", Arg.Any<CancellationToken>())
            .Returns(new ObjectInfo("report", 12, null, null, null, 1, null));
        _factory.ObjectStoreAdapter.DownloadObjectAsync(envId, "bucket", "report", Arg.Any<CancellationToken>())
            .Returns<byte[]?>(x => throw new ConnectionException("test", "Object store unavailable"));

        using var response = await _client.GetAsync(
            $"/api/environments/{envId}/objectstore/buckets/bucket/objects/report/download",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.BadGateway);
        response.Content.Headers.ContentType?.MediaType.ShouldBe("application/problem+json");
    }

    [Fact]
    public async Task DownloadObject_WhenObjectExceedsDownloadLimit_ShouldReturn413()
    {
        var envId = Guid.NewGuid();
        _factory.ObjectStoreAdapter.GetObjectInfoAsync(envId, "bucket", "large.bin", Arg.Any<CancellationToken>())
            .Returns(new ObjectInfo(
                Name: "large.bin",
                Size: ObjectStoreUploadOptions.DefaultMaxDownloadBytes + 1,
                Description: null,
                ContentType: "application/octet-stream",
                LastModified: DateTimeOffset.UtcNow,
                Chunks: 1,
                Digest: "digest"));

        var response = await _client.GetAsync(
            $"/api/environments/{envId}/objectstore/buckets/bucket/objects/large.bin/download",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.RequestEntityTooLarge);
        await _factory.ObjectStoreAdapter.DidNotReceiveWithAnyArgs().DownloadObjectAsync(
            default,
            string.Empty,
            string.Empty,
            Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("report%232")]
    [InlineData("report%3F2")]
    [InlineData("report%2523")]
    public async Task UploadObject_ShouldReturnEscapedLocation(string escapedName)
    {
        var envId = Guid.NewGuid();
        var path = $"/api/environments/{envId}/objectstore/buckets/bucket/objects/{escapedName}";
        _factory.ObjectStoreAdapter.UploadObjectAsync(
            envId, "bucket", Arg.Any<string>(), Arg.Any<byte[]>(), Arg.Any<string?>(), Arg.Any<CancellationToken>()).Returns(true);
        using var content = new ByteArrayContent([1]);

        using var response = await _client.PostAsync($"{path}/upload", content, TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        response.Headers.Location?.OriginalString.ShouldBe(path);
    }

    [Theory]
    [InlineData("POST", "/upload")]
    [InlineData("DELETE", "")]
    public async Task WriteObject_WhenBucketNotFound_ShouldReturn404Problem(string method, string suffix)
    {
        using var request = new HttpRequestMessage(
            new HttpMethod(method),
            $"/api/environments/{Guid.NewGuid()}/objectstore/buckets/missing/objects/file.txt{suffix}");
        request.Headers.Add("X-Confirm", "true");

        using var response = await _client.SendAsync(request, TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        response.Content.Headers.ContentType?.MediaType.ShouldBe("application/problem+json");
    }

    [Fact]
    public async Task UploadObject_WhenContentLengthExceedsLimit_ShouldReturn413()
    {
        _factory.ObjectStoreAdapter.ClearReceivedCalls();
        var envId = Guid.NewGuid();
        using var request = new HttpRequestMessage(
            HttpMethod.Post,
            $"/api/environments/{envId}/objectstore/buckets/bucket/objects/large.bin/upload")
        {
            Content = new DeclaredLengthContent(ObjectStoreUploadOptions.DefaultMaxUploadBytes + 1)
        };

        var response = await _client.SendAsync(request, TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.RequestEntityTooLarge);
        await _factory.ObjectStoreAdapter.DidNotReceiveWithAnyArgs().UploadObjectAsync(
            default,
            string.Empty,
            string.Empty,
            [],
            default,
            Arg.Any<CancellationToken>());
    }

    private sealed class DeclaredLengthContent(long contentLength) : HttpContent
    {
        protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) =>
            Task.CompletedTask;

        protected override bool TryComputeLength(out long length)
        {
            length = contentLength;
            return true;
        }
    }
}
