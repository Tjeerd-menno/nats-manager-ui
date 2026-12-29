using NatsManager.Application.Common;
using NatsManager.Application.Modules.Audit.Queries;
using NatsManager.Domain.Modules.Common;
using NatsManager.Web.Security;

namespace NatsManager.Web.Endpoints;

public static class AuditEndpoints
{
    public static void MapAuditEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/audit")
            .RequireAuthorization(AuthorizationPolicyNames.AuditRead);

        group.MapGet("/events", GetAuditEvents);
    }

    private sealed record AuditFilters(
        Guid? ActorId, ActionType? ActionType, ResourceType? ResourceType,
        Guid? EnvironmentId, DateTimeOffset? FromDate, DateTimeOffset? ToDate, AuditSource? Source);

    private static Task<IResult> GetAuditEvents(
        IUseCase<GetAuditEventsQuery, AuditEventsResult> useCase,
        [AsParameters] AuditFilters filters,
        int page = 1,
        int pageSize = 50,
        CancellationToken cancellationToken = default) =>
        useCase.ExecuteToResultAsync(new GetAuditEventsQuery
        {
            Page = page,
            PageSize = pageSize,
            ActorId = filters.ActorId,
            ActionType = filters.ActionType,
            ResourceType = filters.ResourceType,
            EnvironmentId = filters.EnvironmentId,
            FromDate = filters.FromDate,
            ToDate = filters.ToDate,
            Source = filters.Source
        }, cancellationToken);
}
