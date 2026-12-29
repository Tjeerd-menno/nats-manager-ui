using System.Net;
using Shouldly;
using NSubstitute;
using NatsManager.Application.Modules.JetStream.Models;
using NatsManager.Domain.Modules.Auth;

namespace NatsManager.Web.Tests.Endpoints;

public sealed class JetStreamReadEndpointTests : IClassFixture<NatsManagerWebAppFactory>
{
    private readonly HttpClient _client;
    private readonly NatsManagerWebAppFactory _factory;

    public JetStreamReadEndpointTests(NatsManagerWebAppFactory factory)
    {
        _factory = factory;
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task GetStreams_ShouldReturn200()
    {
        var envId = Guid.NewGuid();
        _factory.JetStreamReadAdapter.ListStreamsAsync(envId, Arg.Any<CancellationToken>())
            .Returns(new List<StreamInfo>());

        var response = await _client.GetAsync(
            $"/api/environments/{envId}/jetstream/streams",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task GetStreamDetail_ShouldReturn200()
    {
        var envId = Guid.NewGuid();
        var stream = new StreamInfo("orders", "Orders stream", ["orders.>"], "Limits", "File",
            100, 1024, 1, DateTimeOffset.UtcNow,
            new StreamState(100, 1024, null, null, 1, 100));
        var config = new StreamConfig("orders", "Orders stream", ["orders.>"], "Limits", -1, -1, -1, "File", 1, "Old", -1, false, false, false);
        _factory.JetStreamReadAdapter.GetStreamAsync(envId, "orders", Arg.Any<CancellationToken>())
            .Returns(stream);
        _factory.JetStreamReadAdapter.GetStreamConfigAsync(envId, "orders", Arg.Any<CancellationToken>())
            .Returns(config);
        _factory.JetStreamReadAdapter.ListConsumersAsync(envId, "orders", Arg.Any<CancellationToken>())
            .Returns(new List<ConsumerInfo>());

        var response = await _client.GetAsync(
            $"/api/environments/{envId}/jetstream/streams/orders",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task GetConsumers_ShouldReturn200()
    {
        var envId = Guid.NewGuid();
        _factory.JetStreamReadAdapter.ListConsumersAsync(envId, "orders", Arg.Any<CancellationToken>())
            .Returns(new List<ConsumerInfo>());

        var response = await _client.GetAsync(
            $"/api/environments/{envId}/jetstream/streams/orders/consumers",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task GetConsumers_WithInvalidPagination_ShouldReturn400()
    {
        var envId = Guid.NewGuid();

        var response = await _client.GetAsync(
            $"/api/environments/{envId}/jetstream/streams/orders/consumers?page=0&pageSize=0",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task GetStreamMessages_WhenAuthenticatedWithoutOperatorAccess_ShouldReturn403()
    {
        var envId = Guid.NewGuid();
        using var client = _factory.CreateAuthenticatedClient(Role.PredefinedNames.Auditor);

        var response = await client.GetAsync(
            $"/api/environments/{envId}/jetstream/streams/orders/messages",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        await _factory.JetStreamReadAdapter.DidNotReceiveWithAnyArgs().GetStreamMessagesAsync(
            default,
            string.Empty,
            default,
            default,
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetStreamMessages_WhenCountExceedsLimit_ShouldReturn400()
    {
        var envId = Guid.NewGuid();

        var response = await _client.GetAsync(
            $"/api/environments/{envId}/jetstream/streams/orders/messages?count=501",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        await _factory.JetStreamReadAdapter.DidNotReceiveWithAnyArgs().GetStreamMessagesAsync(
            default,
            string.Empty,
            default,
            default,
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetStreamMessages_WhenCountIsLessThanOne_ShouldReturn400()
    {
        var envId = Guid.NewGuid();

        var response = await _client.GetAsync(
            $"/api/environments/{envId}/jetstream/streams/orders/messages?count=0",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        await _factory.JetStreamReadAdapter.DidNotReceiveWithAnyArgs().GetStreamMessagesAsync(
            default,
            string.Empty,
            default,
            default,
            Arg.Any<CancellationToken>());
    }
}
