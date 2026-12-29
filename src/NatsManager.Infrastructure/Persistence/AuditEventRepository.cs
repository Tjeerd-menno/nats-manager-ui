using Microsoft.EntityFrameworkCore;
using NatsManager.Application.Modules.Audit.Ports;
using NatsManager.Application.Modules.Audit.Queries;
using NatsManager.Domain.Modules.Audit;

namespace NatsManager.Infrastructure.Persistence;

public sealed class AuditEventRepository(AppDbContext context) : IAuditEventRepository
{
    public async Task AddAsync(AuditEvent auditEvent, CancellationToken cancellationToken = default)
    {
        context.AuditEvents.Add(auditEvent);
        await context.SaveChangesAsync(cancellationToken);
    }

    public async Task<(IReadOnlyList<AuditEvent> Items, int TotalCount)> GetPagedAsync(
        GetAuditEventsQuery request,
        CancellationToken cancellationToken = default)
    {
        var query = context.AuditEvents.AsNoTracking().AsQueryable();

        if (request.ActorId.HasValue)
        {
            query = query.Where(e => e.ActorId == request.ActorId.Value);
        }

        if (request.ActionType.HasValue)
        {
            query = query.Where(e => e.ActionType == request.ActionType.Value);
        }

        if (request.ResourceType.HasValue)
        {
            query = query.Where(e => e.ResourceType == request.ResourceType.Value);
        }

        if (request.EnvironmentId.HasValue)
        {
            query = query.Where(e => e.EnvironmentId == request.EnvironmentId.Value);
        }

        if (request.Source.HasValue)
        {
            query = query.Where(e => e.Source == request.Source.Value);
        }

        if (context.Database.IsSqlite())
        {
            return await GetPagedForSqliteAsync(query, request.Page, request.PageSize, request.FromDate, request.ToDate, cancellationToken);
        }

        if (request.FromDate.HasValue)
        {
            query = query.Where(e => e.Timestamp >= request.FromDate.Value);
        }

        if (request.ToDate.HasValue)
        {
            query = query.Where(e => e.Timestamp <= request.ToDate.Value);
        }

        var totalCount = await query.CountAsync(cancellationToken);
        var items = await query
            .OrderByDescending(e => e.Timestamp)
            .Skip((request.Page - 1) * request.PageSize)
            .Take(request.PageSize)
            .ToListAsync(cancellationToken);

        return (items, totalCount);
    }

    private static async Task<(IReadOnlyList<AuditEvent> Items, int TotalCount)> GetPagedForSqliteAsync(
        IQueryable<AuditEvent> query,
        int page,
        int pageSize,
        DateTimeOffset? fromDate,
        DateTimeOffset? toDate,
        CancellationToken cancellationToken)
    {
        // SQLite stores DateTimeOffset values as text, but EF Core does not translate
        // ordering/range comparisons for DateTimeOffset. Apply non-temporal filters in SQL,
        // then perform timestamp filtering, ordering, and pagination in memory.
        var events = await query.ToListAsync(cancellationToken);
        IEnumerable<AuditEvent> filteredEvents = events;

        if (fromDate.HasValue)
        {
            filteredEvents = filteredEvents.Where(e => e.Timestamp >= fromDate.Value);
        }

        if (toDate.HasValue)
        {
            filteredEvents = filteredEvents.Where(e => e.Timestamp <= toDate.Value);
        }

        var orderedEvents = filteredEvents
            .OrderByDescending(e => e.Timestamp)
            .ToList();

        var items = orderedEvents
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToList();

        return (items, orderedEvents.Count);
    }
}
