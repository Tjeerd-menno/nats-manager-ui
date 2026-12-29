using Microsoft.Extensions.Options;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Application.Modules.Monitoring;
using NatsManager.Application.Modules.Monitoring.Models.ClusterObservability;
using NatsManager.Application.Modules.Monitoring.Ports.ClusterObservability;

namespace NatsManager.Web.BackgroundServices;

/// <summary>
/// Background service that polls cluster monitoring endpoints for each environment
/// and stores observations in IClusterObservationStore.
/// Isolates per-environment failures — one environment failure does not affect others.
/// </summary>
public sealed partial class ClusterObservationPoller(
    IServiceScopeFactory scopeFactory,
    IClusterObservationStore observationStore,
    IOptions<MonitoringOptions> options,
    ILogger<ClusterObservationPoller> logger) : BackgroundService
{
    private readonly Dictionary<Guid, DateTimeOffset> _nextPollTimes = [];

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        LogPollerStarted();

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await PollDueEnvironmentsAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                LogPollerError(ex);
            }

            await Task.Delay(TimeSpan.FromSeconds(1), stoppingToken);
        }

        LogPollerStopped();
    }

    internal async Task PollDueEnvironmentsAsync(CancellationToken ct)
    {
        using var scope = scopeFactory.CreateScope();
        // Hosted services are singletons, so scoped dependencies must be resolved
        // from a scope created for each polling cycle.
        var environmentRepository = scope.ServiceProvider.GetRequiredService<IEnvironmentRepository>();
        var clusterMonitoringAdapter = scope.ServiceProvider.GetRequiredService<IClusterMonitoringAdapter>();
        var environments = await environmentRepository.GetEnabledAsync(ct);
        var monitorableIds = environments
            .Where(e => e.MonitoringUrl is not null)
            .Select(e => e.Id)
            .ToArray();

        var now = DateTimeOffset.UtcNow;
        var intervalSecs = options.Value.ClusterPollingIntervalSeconds;

        foreach (var environmentId in monitorableIds)
        {
            if (_nextPollTimes.TryGetValue(environmentId, out var next) && now < next)
                continue;

            _nextPollTimes[environmentId] = now.AddSeconds(intervalSecs);

            try
            {
                LogPollingEnvironment(environmentId);
                var observation = await clusterMonitoringAdapter.GetClusterObservationAsync(environmentId, ct);
                observationStore.StoreObservation(observation);
                LogPolledEnvironment(environmentId, observation.Status);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception ex)
            {
                LogEnvironmentPollFailed(environmentId, ex);
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "ClusterObservationPoller started.")]
    private partial void LogPollerStarted();

    [LoggerMessage(Level = LogLevel.Information, Message = "ClusterObservationPoller stopped.")]
    private partial void LogPollerStopped();

    [LoggerMessage(Level = LogLevel.Debug, Message = "Polling cluster observation for environment {EnvironmentId}.")]
    private partial void LogPollingEnvironment(Guid environmentId);

    [LoggerMessage(Level = LogLevel.Debug, Message = "Polled cluster observation for environment {EnvironmentId}: {Status}.")]
    private partial void LogPolledEnvironment(Guid environmentId, ClusterStatus status);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Failed to poll cluster observation for environment {EnvironmentId}.")]
    private partial void LogEnvironmentPollFailed(Guid environmentId, Exception exception);

    [LoggerMessage(Level = LogLevel.Error, Message = "ClusterObservationPoller error.")]
    private partial void LogPollerError(Exception exception);
}
