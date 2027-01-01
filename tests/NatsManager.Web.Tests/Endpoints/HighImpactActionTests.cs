using System.Net;
using System.Net.Http.Json;
using System.Text;
using Microsoft.AspNetCore.Mvc;
using NatsManager.Domain.Modules.Auth;
using NSubstitute;
using Shouldly;
using NatsEnvironment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Web.Tests.Endpoints;

public sealed class HighImpactActionTests(NatsManagerWebAppFactory factory) : IClassFixture<NatsManagerWebAppFactory>
{
    [Theory]
    [InlineData("POST", "jetstream/streams", """{"name":"orders","subjects":["orders.>"]}""")]
    [InlineData("PUT", "jetstream/streams/orders", """{"subjects":["orders.>"]}""")]
    [InlineData("DELETE", "jetstream/streams/orders")]
    [InlineData("POST", "jetstream/streams/orders/purge")]
    [InlineData("POST", "jetstream/streams/orders/consumers", """{"name":"worker"}""")]
    [InlineData("DELETE", "jetstream/streams/orders/consumers/worker")]
    [InlineData("POST", "kv/buckets", """{"bucketName":"orders"}""")]
    [InlineData("DELETE", "kv/buckets/orders")]
    [InlineData("PUT", "kv/buckets/orders/keys/key", """{"value":"YQ=="}""")]
    [InlineData("DELETE", "kv/buckets/orders/keys/key")]
    [InlineData("POST", "objectstore/buckets", """{"bucketName":"orders"}""")]
    [InlineData("DELETE", "objectstore/buckets/orders")]
    [InlineData("POST", "objectstore/buckets/orders/objects/file/upload")]
    [InlineData("DELETE", "objectstore/buckets/orders/objects/file")]
    [InlineData("POST", "core-nats/publish", """{"subject":"orders","payload":"hello"}""")]
    [InlineData("GET", "core-nats/stream")]
    [InlineData("POST", "services/orders/test", """{"subject":"orders"}""")]
    public async Task ProductionOperator_IsBlockedBeforeConfirmationOrAction(string method, string path, string? body = null)
    {
        var id = CreateProductionEnvironment();
        using var client = factory.CreateAuthenticatedClientWithScopedRole(Role.PredefinedNames.Operator, id);
        using var request = new HttpRequestMessage(new HttpMethod(method), $"/api/environments/{id}/{path}");
        if (body is not null) request.Content = new StringContent(body, Encoding.UTF8, "application/json");

        var ct = TestContext.Current.CancellationToken;
        using var response = await client.SendAsync(request, ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        var problem = await response.Content.ReadFromJsonAsync<ProblemDetails>(ct);
        problem.ShouldNotBeNull().Title.ShouldBe("Production safeguard blocked this action");
    }

    [Theory]
    [InlineData("DELETE", "objectstore/buckets/orders/objects/file")]
    [InlineData("POST", "jetstream/streams/orders/purge")]
    public async Task ProductionOperator_ConfirmationDoesNotAuthorizeDestructiveWrites(string method, string path)
    {
        var id = CreateProductionEnvironment();
        using var client = factory.CreateAuthenticatedClientWithScopedRole(Role.PredefinedNames.Operator, id);
        using var request = new HttpRequestMessage(new HttpMethod(method), $"/api/environments/{id}/{path}");
        request.Headers.Add("X-Confirm", "true");

        using var response = await client.SendAsync(request, TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        await factory.ObjectStoreAdapter.DidNotReceive().DeleteObjectAsync(id, Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>());
        await factory.JetStreamWriteAdapter.DidNotReceive().PurgeStreamAsync(id, Arg.Any<string>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("")]
    [InlineData("null")]
    [InlineData("{")]
    public async Task InvalidBody_IsRejectedBeforeProductionCheck(string body)
    {
        var id = CreateProductionEnvironment();
        using var client = factory.CreateAuthenticatedClientWithScopedRole(Role.PredefinedNames.Operator, id);
        using var content = new StringContent(body, Encoding.UTF8, "application/json");

        using var response = await client.PostAsync($"/api/environments/{id}/core-nats/publish", content, TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        await factory.EnvironmentRepository.DidNotReceive().GetByIdAsync(id, Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("DELETE", "objectstore/buckets/orders/objects/file")]
    [InlineData("POST", "jetstream/streams/orders/purge")]
    public async Task ProductionAdministrator_MustConfirmDestructiveAction(string method, string path)
    {
        var id = CreateProductionEnvironment();
        using var client = factory.CreateAuthenticatedClientWithScopedRole(Role.PredefinedNames.Administrator, id);
        var url = $"/api/environments/{id}/{path}";
        factory.ObjectStoreAdapter.DeleteObjectAsync(id, "orders", "file", Arg.Any<CancellationToken>()).Returns(true);
        var ct = TestContext.Current.CancellationToken;
        using var missing = new HttpRequestMessage(new HttpMethod(method), url);
        using var rejected = await client.SendAsync(missing, ct);
        await rejected.ShouldBeConfirmationValidationProblem();
        await factory.ObjectStoreAdapter.DidNotReceive().DeleteObjectAsync(id, "orders", "file", Arg.Any<CancellationToken>());
        await factory.JetStreamWriteAdapter.DidNotReceive().PurgeStreamAsync(id, "orders", Arg.Any<CancellationToken>());

        using var confirmed = new HttpRequestMessage(new HttpMethod(method), url);
        confirmed.Headers.Add("X-Confirm", "TrUe");
        using var accepted = await client.SendAsync(confirmed, ct);
        accepted.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        if (method == "DELETE")
            await factory.ObjectStoreAdapter.Received(1).DeleteObjectAsync(id, "orders", "file", Arg.Any<CancellationToken>());
        else
            await factory.JetStreamWriteAdapter.Received(1).PurgeStreamAsync(id, "orders", Arg.Any<CancellationToken>());
    }

    private Guid CreateProductionEnvironment()
    {
        var env = NatsEnvironment.Create("prod", "nats://localhost:4222", isProduction: true);
        factory.EnvironmentRepository.GetByIdAsync(env.Id, Arg.Any<CancellationToken>()).Returns(env);
        return env.Id;
    }
}
