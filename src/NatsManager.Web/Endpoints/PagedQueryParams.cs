using Microsoft.AspNetCore.Mvc;

namespace NatsManager.Web.Endpoints;

public sealed record PagedQueryParams
{
    [FromQuery] public int? Page { get; init; }
    [FromQuery] public int? PageSize { get; init; }
    [FromQuery] public string? SortBy { get; init; }
    [FromQuery] public string? SortOrder { get; init; }
    [FromQuery] public string? Search { get; init; }
}
