using NatsManager.Application.Modules.Audit.Queries;
using NatsManager.Domain.Modules.Audit;

namespace NatsManager.Application.Modules.Audit.Ports;

public interface IAuditEventRepository
{
    Task AddAsync(AuditEvent auditEvent, CancellationToken cancellationToken = default);
    Task<(IReadOnlyList<AuditEvent> Items, int TotalCount)> GetPagedAsync(
        GetAuditEventsQuery request,
        CancellationToken cancellationToken = default);
}
