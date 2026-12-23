using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using NatsManager.Domain.Modules.Auth;
using NatsManager.Web.Security;
using NSubstitute;
using Shouldly;
using Environment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Web.Tests.Endpoints;

public sealed class HighImpactSafeguardTests(NatsManagerWebAppFactory factory) : IClassFixture<NatsManagerWebAppFactory>
{
    private const string EnvironmentRoutePrefix = "/api/environments/{envId";
    private static readonly string[] MutatingMethods = ["POST", "PUT", "PATCH", "DELETE"];

    /// <summary>
    /// Every route that carries the safeguard, with a request that binds successfully, so the
    /// safeguard (not model binding) decides the response.
    /// </summary>
    private static readonly GuardedRoute[] GuardedRoutes =
    [
        new("POST", "core-nats/publish", "core-nats/publish", """{"subject":"orders.created","payload":"hello"}"""),
        new("GET", "core-nats/stream", "core-nats/stream?subject=orders.created"),
        new("POST", "jetstream/streams", "jetstream/streams", """{"name":"orders","subjects":["orders.>"]}"""),
        new("PUT", "jetstream/streams/{streamName}", "jetstream/streams/orders", """{"subjects":["orders.>"]}"""),
        new("DELETE", "jetstream/streams/{streamName}", "jetstream/streams/orders", Destructive: true),
        new("POST", "jetstream/streams/{streamName}/purge", "jetstream/streams/orders/purge", Destructive: true),
        new("POST", "jetstream/streams/{streamName}/consumers", "jetstream/streams/orders/consumers", """{"name":"worker"}"""),
        new("DELETE", "jetstream/streams/{streamName}/consumers/{consumerName}", "jetstream/streams/orders/consumers/worker", Destructive: true),
        new("POST", "kv/buckets", "kv/buckets", """{"bucketName":"config"}"""),
        new("DELETE", "kv/buckets/{bucket}", "kv/buckets/config", Destructive: true),
        new("PUT", "kv/buckets/{bucket}/keys/{key}", "kv/buckets/config/keys/mode", """{"value":"on"}"""),
        new("DELETE", "kv/buckets/{bucket}/keys/{key}", "kv/buckets/config/keys/mode", Destructive: true),
        new("POST", "objectstore/buckets", "objectstore/buckets", """{"bucketName":"files"}"""),
        new("DELETE", "objectstore/buckets/{bucket}", "objectstore/buckets/files", Destructive: true),
        new("POST", "objectstore/buckets/{bucket}/objects/{objectName}/upload", "objectstore/buckets/files/objects/report.txt/upload", "content"),
        new("DELETE", "objectstore/buckets/{bucket}/objects/{objectName}", "objectstore/buckets/files/objects/report.txt", Destructive: true),
        new("POST", "services/{name}/test", "services/svc/test", """{"subject":"svc.ping"}"""),
    ];

    public static TheoryData<string> AllGuardedRoutes => ToTheoryData(GuardedRoutes);

    public static TheoryData<string> DestructiveRoutes => ToTheoryData(GuardedRoutes.Where(route => route.Destructive));

    [Theory]
    [MemberData(nameof(AllGuardedRoutes))]
    public async Task GuardedRoute_InProductionAsOperatorWithoutConfirmation_ShouldReturn403(string route)
    {
        var guardedRoute = Find(route);
        var environment = Environment.Create("prod", "nats://localhost:4222", isProduction: true);
        factory.EnvironmentRepository.GetByIdAsync(environment.Id, Arg.Any<CancellationToken>()).Returns(environment);
        using var client = factory.CreateAuthenticatedClient(Role.PredefinedNames.Operator);
        using var request = guardedRoute.CreateRequest(environment.Id);

        using var response = await client.SendAsync(request, TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        json.RootElement.GetProperty("title").GetString().ShouldBe("Production safeguard blocked this action");
    }

    [Theory]
    [MemberData(nameof(DestructiveRoutes))]
    public async Task DestructiveRoute_WithoutConfirmation_ShouldReturn400(string route)
    {
        var guardedRoute = Find(route);
        using var client = factory.CreateClient();
        using var request = guardedRoute.CreateRequest(Guid.NewGuid());

        using var response = await client.SendAsync(request, TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        json.RootElement.GetProperty("errors").GetProperty("X-Confirm").EnumerateArray().Single().GetString()
            .ShouldBe("X-Confirm header must be 'true' for destructive operations.");
    }

    /// <summary>
    /// Guards future routes: anything that changes state in an environment must run the
    /// production safeguard, and anything that deletes or purges must also ask for confirmation.
    /// </summary>
    [Fact]
    public void EveryMutatingEnvironmentOperation_ShouldDeclareHighImpactSafeguard()
    {
        var mutatingRoutes = EnvironmentRoutes()
            .Where(endpoint => HttpMethods(endpoint).Any(method => MutatingMethods.Contains(method, StringComparer.OrdinalIgnoreCase)))
            .ToList();

        var unguarded = mutatingRoutes
            .Where(endpoint => endpoint.Metadata.GetMetadata<HighImpactSafeguardMetadata>() is null)
            .Select(endpoint => $"{endpoint.DisplayName} has no high-impact safeguard; add .RequireHighImpactSafeguard() to its registration.")
            .ToList();

        var unconfirmed = mutatingRoutes
            .Where(endpoint => IsDestructive(endpoint)
                && endpoint.Metadata.GetMetadata<HighImpactSafeguardMetadata>() is not { RequireConfirmation: true })
            .Select(endpoint => $"{endpoint.DisplayName} deletes or purges data; register it with .RequireHighImpactSafeguard(requireConfirmation: true).")
            .ToList();

        mutatingRoutes.ShouldNotBeEmpty();
        unguarded.ShouldBeEmpty();
        unconfirmed.ShouldBeEmpty();
    }

    /// <summary>
    /// Keeps the behavioural theories above complete: a newly guarded route must be added to
    /// <see cref="GuardedRoutes"/> so its 403 (and 400) responses are exercised.
    /// </summary>
    [Fact]
    public void GuardedRouteTable_ShouldMatchEveryRouteThatDeclaresTheSafeguard()
    {
        var declared = EnvironmentRoutes()
            .Select(endpoint => (Endpoint: endpoint, Metadata: endpoint.Metadata.GetMetadata<HighImpactSafeguardMetadata>()))
            .Where(item => item.Metadata is not null)
            .SelectMany(item => HttpMethods(item.Endpoint).Select(method =>
                $"{method} {RelativeTemplate(item.Endpoint)} confirm={item.Metadata!.RequireConfirmation}"))
            .Order(StringComparer.Ordinal)
            .ToList();

        var tabled = GuardedRoutes
            .Select(route => $"{route.Method} {route.Template} confirm={route.Destructive}")
            .Order(StringComparer.Ordinal)
            .ToList();

        declared.ShouldBe(tabled);
    }

    private IEnumerable<RouteEndpoint> EnvironmentRoutes()
        => factory.Services.GetRequiredService<EndpointDataSource>().Endpoints
            .OfType<RouteEndpoint>()
            .Where(endpoint => endpoint.RoutePattern.RawText?.StartsWith(EnvironmentRoutePrefix, StringComparison.Ordinal) == true);

    private static IEnumerable<string> HttpMethods(RouteEndpoint endpoint)
        => endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()?.HttpMethods ?? [];

    private static bool IsDestructive(RouteEndpoint endpoint)
        => HttpMethods(endpoint).Contains("DELETE", StringComparer.OrdinalIgnoreCase)
            || endpoint.RoutePattern.RawText!.EndsWith("/purge", StringComparison.Ordinal);

    /// <summary>Strips "/api/environments/{envId:guid}/" so templates read the same as the table.</summary>
    private static string RelativeTemplate(RouteEndpoint endpoint)
    {
        var rawText = endpoint.RoutePattern.RawText!;
        var afterEnvironment = rawText.IndexOf('}', StringComparison.Ordinal) + 1;
        return rawText[afterEnvironment..].TrimStart('/');
    }

    private static GuardedRoute Find(string route)
        => GuardedRoutes.Single(candidate => string.Equals(candidate.ToString(), route, StringComparison.Ordinal));

    private static TheoryData<string> ToTheoryData(IEnumerable<GuardedRoute> routes)
    {
        var data = new TheoryData<string>();
        foreach (var route in routes)
        {
            data.Add(route.ToString());
        }

        return data;
    }

    private sealed record GuardedRoute(string Method, string Template, string Path, string? Body = null, bool Destructive = false)
    {
        public HttpRequestMessage CreateRequest(Guid environmentId)
        {
            var request = new HttpRequestMessage(new HttpMethod(Method), $"/api/environments/{environmentId}/{Path}");
            if (Body is not null)
            {
                request.Content = new StringContent(Body, Encoding.UTF8, "application/json");
            }

            return request;
        }

        public override string ToString() => $"{Method} {Template}";
    }
}
