using System.Net;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using NatsManager.Domain.Modules.Auth;
using NatsManager.Web.Security;
using NSubstitute;
using Shouldly;
using Environment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Web.Tests.Endpoints;

public sealed class EnvironmentReadAuthorizationTests(NatsManagerWebAppFactory factory) : IClassFixture<NatsManagerWebAppFactory>
{
    private static readonly string[] EnvironmentRouteParameters = ["envId", "id", "environmentId"];

    [Theory]
    [InlineData("")]
    [InlineData("/monitoring/dashboard")]
    [InlineData("/services")]
    [InlineData("/services/svc")]
    [InlineData("/jetstream/streams")]
    [InlineData("/jetstream/streams/orders")]
    [InlineData("/jetstream/streams/orders/consumers")]
    [InlineData("/jetstream/streams/orders/consumers/worker")]
    [InlineData("/kv/buckets")]
    [InlineData("/kv/buckets/config")]
    [InlineData("/objectstore/buckets")]
    [InlineData("/objectstore/buckets/files")]
    [InlineData("/objectstore/buckets/files/objects")]
    [InlineData("/relationships?resourceType=Stream&resourceId=orders")]
    [InlineData("/relationships/map?resourceType=Stream&resourceId=orders")]
    [InlineData("/relationships/nodes/node")]
    public async Task Read_WhenUserHasNoRoleForEnvironment_ShouldReturn403(string path)
    {
        using var client = factory.CreateAuthenticatedClientWithScopedRole(Role.PredefinedNames.Administrator, Guid.NewGuid());

        var response = await client.GetAsync(
            $"/api/environments/{Guid.NewGuid()}{path}",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Theory]
    [InlineData(Role.PredefinedNames.ReadOnly)]
    [InlineData(Role.PredefinedNames.Operator)]
    [InlineData(Role.PredefinedNames.Administrator)]
    [InlineData(Role.PredefinedNames.Auditor)]
    public async Task Read_WhenUserHasScopedRoleForEnvironment_ShouldReturn200(string role)
    {
        var ct = TestContext.Current.CancellationToken;
        var environment = Environment.Create("Readable", "nats://localhost:4222");
        factory.EnvironmentRepository.GetByIdAsync(environment.Id, Arg.Any<CancellationToken>()).Returns(environment);
        using var client = factory.CreateAuthenticatedClientWithScopedRole(role, environment.Id);

        var detail = await client.GetAsync($"/api/environments/{environment.Id}", ct);
        var buckets = await client.GetAsync($"/api/environments/{environment.Id}/kv/buckets", ct);

        detail.StatusCode.ShouldBe(HttpStatusCode.OK);
        buckets.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task ListEnvironments_WhenUserHasOnlyScopedRole_ShouldRestrictToThatEnvironment()
    {
        var environmentId = Guid.NewGuid();
        using var client = factory.CreateAuthenticatedClientWithScopedRole(Role.PredefinedNames.ReadOnly, environmentId);

        var restriction = await ListAndCaptureRestrictionAsync(client);

        restriction.ShouldNotBeNull().ShouldBe([environmentId]);
    }

    [Fact]
    public async Task ListEnvironments_WhenUserHasNoReadRole_ShouldRestrictToNothing()
    {
        using var client = factory.CreateAuthenticatedClient("SomeOtherRole");

        var restriction = await ListAndCaptureRestrictionAsync(client);

        restriction.ShouldNotBeNull().ShouldBeEmpty();
    }

    [Fact]
    public async Task ListEnvironments_WhenUserHasGlobalRole_ShouldNotRestrict()
    {
        using var client = factory.CreateAuthenticatedClient(Role.PredefinedNames.ReadOnly);

        var restriction = await ListAndCaptureRestrictionAsync(client);

        restriction.ShouldBeNull();
    }

    private async Task<IReadOnlyCollection<Guid>?> ListAndCaptureRestrictionAsync(HttpClient client)
    {
        IReadOnlyCollection<Guid>? restriction = [Guid.Empty];
        factory.EnvironmentRepository.GetPagedAsync(
            Arg.Any<int>(), Arg.Any<int>(), Arg.Any<string?>(), Arg.Any<string?>(), Arg.Any<bool>(),
            Arg.Do<IReadOnlyCollection<Guid>?>(ids => restriction = ids), Arg.Any<CancellationToken>())
            .Returns((Array.Empty<Environment>(), 0));

        var response = await client.GetAsync("/api/environments");

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        return restriction;
    }

    /// <summary>
    /// Guards future routes: anything addressed to an environment must declare who may use it,
    /// because a bare RequireAuthorization() only checks that the caller is logged in.
    /// </summary>
    [Fact]
    public void EveryEnvironmentRoute_ShouldRequireAnEnvironmentScopedPolicy()
    {
        var routes = factory.Services.GetRequiredService<EndpointDataSource>().Endpoints
            .OfType<RouteEndpoint>()
            .Where(endpoint => endpoint.RoutePattern.RawText?.StartsWith("/api/environments", StringComparison.Ordinal) == true
                && endpoint.RoutePattern.Parameters.Any(parameter => EnvironmentRouteParameters.Contains(parameter.Name)))
            .ToList();

        var unprotected = routes
            .Where(endpoint => !endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>().Any(data =>
                data.Policy is AuthorizationPolicyNames.EnvironmentReadAccess or AuthorizationPolicyNames.OperatorAccess))
            .Select(endpoint => endpoint.DisplayName)
            .ToList();

        routes.ShouldNotBeEmpty();
        unprotected.ShouldBeEmpty();
    }
}
