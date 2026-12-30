using NatsManager.Domain.Modules.Common;

namespace NatsManager.Domain.Modules.Audit;

public readonly record struct AuditTarget(ResourceType Type, string Id, string Name, Guid? EnvironmentId);

public sealed class AuditEvent
{
    public Guid Id { get; private set; }
    public DateTimeOffset Timestamp { get; private set; }
    public Guid? ActorId { get; private set; }
    public string ActorName { get; private set; } = string.Empty;
    public ActionType ActionType { get; private set; }
    public ResourceType ResourceType { get; private set; }
    public string ResourceId { get; private set; } = string.Empty;
    public string ResourceName { get; private set; } = string.Empty;
    public Guid? EnvironmentId { get; private set; }
    public Outcome Outcome { get; private set; }
    public string? Details { get; private set; }
    public AuditSource Source { get; private set; }

    private AuditEvent() { }

    public static AuditEvent Create(
        Guid? actorId,
        string actorName,
        ActionType actionType,
        AuditTarget target,
        Outcome outcome,
        string? details,
        AuditSource source)
        => Create(TimeProvider.System, (actorId, actorName), actionType, target, outcome, details, source);

    internal static AuditEvent Create(
        TimeProvider clock,
        (Guid? Id, string Name) actor,
        ActionType actionType,
        AuditTarget target,
        Outcome outcome,
        string? details,
        AuditSource source)
    {
        var (actorId, actorName) = actor;
        ArgumentException.ThrowIfNullOrWhiteSpace(actorName);
        var (resourceType, resourceId, resourceName, environmentId) = target;
        ArgumentException.ThrowIfNullOrWhiteSpace(resourceId);
        ArgumentException.ThrowIfNullOrWhiteSpace(resourceName);

        return new AuditEvent
        {
            Id = Guid.NewGuid(),
            Timestamp = clock.GetUtcNow(),
            ActorId = actorId,
            ActorName = actorName.Trim(),
            ActionType = actionType,
            ResourceType = resourceType,
            ResourceId = resourceId.Trim(),
            ResourceName = resourceName.Trim(),
            EnvironmentId = environmentId,
            Outcome = outcome,
            Details = details,
            Source = source
        };
    }
}
