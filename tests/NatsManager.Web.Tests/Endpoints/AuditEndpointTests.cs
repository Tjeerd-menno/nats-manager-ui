using System.Net;
using Shouldly;
using NSubstitute;
using NatsManager.Application.Modules.Audit.Queries;
using NatsManager.Domain.Modules.Audit;
using NatsManager.Domain.Modules.Auth;
using NatsManager.Domain.Modules.Common;

namespace NatsManager.Web.Tests.Endpoints;

public sealed class AuditEndpointTests : IClassFixture<NatsManagerWebAppFactory>
{
    private readonly HttpClient _client;
    private readonly NatsManagerWebAppFactory _factory;

    public AuditEndpointTests(NatsManagerWebAppFactory factory)
    {
        _factory = factory;
        _client = factory.CreateAuthenticatedClient(Role.PredefinedNames.Auditor);

        // Set up default return for audit event queries
        _factory.AuditEventRepository.GetPagedAsync(Arg.Any<GetAuditEventsQuery>(), Arg.Any<CancellationToken>())
            .Returns((new List<AuditEvent>() as IReadOnlyList<AuditEvent>, 0));
    }

    [Fact]
    public async Task GetAuditEvents_ShouldReturn200()
    {
        var response = await _client.GetAsync("/api/audit/events", TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task GetAuditEvents_WithFilters_ShouldReturn200()
    {
        var response = await _client.GetAsync(
            "/api/audit/events?page=2&pageSize=10&actionType=Create&resourceType=Stream&source=UserInitiated",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        await _factory.AuditEventRepository.Received(1).GetPagedAsync(
            new GetAuditEventsQuery
            {
                Page = 2,
                PageSize = 10,
                ActionType = ActionType.Create,
                ResourceType = ResourceType.Stream,
                Source = AuditSource.UserInitiated
            },
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetAuditEvents_WhenAnonymous_ShouldReturn401()
    {
        using var client = _factory.CreateAnonymousClient();

        var response = await client.GetAsync("/api/audit/events", TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task GetAuditEvents_WhenAuthenticatedWithoutAuditRole_ShouldReturn403()
    {
        using var client = _factory.CreateAuthenticatedClient(Role.PredefinedNames.Operator);

        var response = await client.GetAsync("/api/audit/events", TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }
}
