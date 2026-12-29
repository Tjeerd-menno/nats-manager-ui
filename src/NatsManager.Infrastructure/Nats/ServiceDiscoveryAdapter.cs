using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using NATS.Client.Core;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Application.Modules.Services.Models;
using NatsManager.Application.Modules.Services.Ports;

namespace NatsManager.Infrastructure.Nats;

public sealed partial class ServiceDiscoveryAdapter(
    INatsConnectionFactory connectionFactory,
    ILogger<ServiceDiscoveryAdapter> logger) : IServiceDiscoveryAdapter
{
    private const string StatsResponseType = "io.nats.micro.v1.stats_response";
    private static readonly TimeSpan DiscoveryTimeout = TimeSpan.FromSeconds(3);

    public async Task<IReadOnlyList<ServiceInfo>> DiscoverServicesAsync(Guid environmentId, CancellationToken cancellationToken = default)
    {
        var connection = (NatsConnection)await connectionFactory.GetConnectionAsync(environmentId, cancellationToken);
        var services = new List<ServiceInfo>();
        var statsByInstance = new Dictionary<string, ServiceStats>(StringComparer.Ordinal);

        try
        {
            var inbox = connection.NewInbox();
            await using var sub = await connection.SubscribeCoreAsync<string>(inbox, cancellationToken: cancellationToken);

            // Every service instance answers both requests on the same inbox, in any order.
            await connection.PublishAsync("$SRV.INFO", replyTo: inbox, cancellationToken: cancellationToken);
            await connection.PublishAsync("$SRV.STATS", replyTo: inbox, cancellationToken: cancellationToken);

            using var timeoutCts = new CancellationTokenSource(DiscoveryTimeout);
            using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, timeoutCts.Token);

            try
            {
                await foreach (var json in sub.Msgs.ReadAllAsync(linkedCts.Token).Select(msg => msg.Data).WithCancellation(linkedCts.Token))
                {
                    AddResponse(json, services, statsByInstance);
                }
            }
            catch (OperationCanceledException) when (timeoutCts.IsCancellationRequested && !cancellationToken.IsCancellationRequested)
            {
                LogDiscoveryCompleted(environmentId, services.Count);
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            LogServiceDiscoveryError(environmentId, ex);
        }

        // Instances answer in a different order each time, so sort to keep the list stable.
        return [.. services
            .OrderBy(service => service.Name, StringComparer.OrdinalIgnoreCase)
            .ThenBy(service => service.Id, StringComparer.Ordinal)
            .Select(service => service with { Stats = statsByInstance.GetValueOrDefault(service.Id) })];
    }

    public async Task<ServiceInfo?> GetServiceAsync(Guid environmentId, string serviceName, CancellationToken cancellationToken = default)
    {
        var services = await DiscoverServicesAsync(environmentId, cancellationToken);
        var instances = services.Where(s => string.Equals(s.Name, serviceName, StringComparison.OrdinalIgnoreCase)).ToList();
        return instances.Count == 0 ? null : instances[0] with { Stats = TotalStats(instances) };
    }

    public async Task<string> TestServiceRequestAsync(Guid environmentId, string subject, string? payload, CancellationToken cancellationToken = default)
    {
        var connection = (NatsConnection)await connectionFactory.GetConnectionAsync(environmentId, cancellationToken);
        var data = payload is not null ? Encoding.UTF8.GetBytes(payload) : [];

        var response = await connection.RequestAsync<byte[], byte[]>(subject, data, cancellationToken: cancellationToken);
        return response.Data is not null ? Encoding.UTF8.GetString(response.Data) : string.Empty;
    }

    private static ServiceStats? TotalStats(IEnumerable<ServiceInfo> instances)
    {
        var stats = instances.Select(instance => instance.Stats).OfType<ServiceStats>().ToList();
        return stats.Count == 0
            ? null
            : new ServiceStats(
                NumRequests: stats.Sum(s => s.NumRequests),
                NumErrors: stats.Sum(s => s.NumErrors),
                ProcessingTime: TimeSpan.FromTicks(stats.Sum(s => s.ProcessingTime.Ticks)),
                Started: stats.Min(s => s.Started));
    }

    private void AddResponse(string? json, List<ServiceInfo> services, Dictionary<string, ServiceStats> statsByInstance)
    {
        if (string.IsNullOrEmpty(json))
            return;

        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;

            if (root.TryGetProperty("type", out var type) && type.GetString() == StatsResponseType)
            {
                statsByInstance[root.GetProperty("id").GetString() ?? string.Empty] = ParseServiceStats(root);
            }
            else
            {
                services.Add(ParseServiceInfo(root));
            }
        }
        catch (Exception ex) when (ex is JsonException or KeyNotFoundException or InvalidOperationException or FormatException)
        {
            LogInvalidServiceResponse(ex);
        }
    }

    private static ServiceStats ParseServiceStats(JsonElement root)
    {
        long requests = 0;
        long errors = 0;
        long processingNanoseconds = 0;

        if (root.TryGetProperty("endpoints", out var endpoints) && endpoints.ValueKind == JsonValueKind.Array)
        {
            foreach (var endpoint in endpoints.EnumerateArray())
            {
                requests += endpoint.GetProperty("num_requests").GetInt64();
                errors += endpoint.GetProperty("num_errors").GetInt64();
                processingNanoseconds += endpoint.GetProperty("processing_time").GetInt64();
            }
        }

        return new ServiceStats(
            NumRequests: requests,
            NumErrors: errors,
            ProcessingTime: TimeSpan.FromTicks(processingNanoseconds / TimeSpan.NanosecondsPerTick),
            Started: root.GetProperty("started").GetDateTimeOffset());
    }

    private static ServiceInfo ParseServiceInfo(JsonElement root)
    {
        var endpoints = new List<ServiceEndpoint>();
        if (root.TryGetProperty("endpoints", out var eps) && eps.ValueKind == JsonValueKind.Array)
        {
            foreach (var ep in eps.EnumerateArray())
            {
                endpoints.Add(new ServiceEndpoint(
                    Name: ep.GetProperty("name").GetString() ?? string.Empty,
                    Subject: ep.GetProperty("subject").GetString() ?? string.Empty,
                    QueueGroup: ep.TryGetProperty("queue_group", out var qg) ? qg.GetString() : null));
            }
        }

        return new ServiceInfo(
            Name: root.GetProperty("name").GetString() ?? string.Empty,
            Id: root.GetProperty("id").GetString() ?? string.Empty,
            Version: root.GetProperty("version").GetString() ?? string.Empty,
            Description: root.TryGetProperty("description", out var desc) ? desc.GetString() ?? string.Empty : string.Empty,
            Endpoints: endpoints,
            Stats: null);
    }

    [LoggerMessage(Level = LogLevel.Debug, Message = "Service discovery window closed in environment {EnvironmentId} with {Count} service instances")]
    private partial void LogDiscoveryCompleted(Guid environmentId, int count);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Ignored a service discovery response that could not be read")]
    private partial void LogInvalidServiceResponse(Exception ex);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Failed to discover services in environment {EnvironmentId}")]
    private partial void LogServiceDiscoveryError(Guid environmentId, Exception ex);
}
