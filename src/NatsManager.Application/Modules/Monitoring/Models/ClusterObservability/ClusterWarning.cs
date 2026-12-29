namespace NatsManager.Application.Modules.Monitoring.Models.ClusterObservability;

public sealed record ClusterWarning(
    string Code,
    string Severity,
    string Message,
    string? ServerId = null)
{
    public static ClusterWarning StaleServer(string serverId) =>
        new("StaleServer", "Warning", $"{serverId} has not refreshed within the configured freshness window", serverId);
}
