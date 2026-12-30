using NatsManager.Application.Common;
using NatsManager.Application.Modules.Dashboard.Models;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Application.Modules.JetStream.Models;
using NatsManager.Application.Modules.JetStream.Ports;
using NatsManager.Application.Modules.KeyValue.Ports;

namespace NatsManager.Application.Modules.Dashboard.Queries;

public sealed record GetDashboardQuery(Guid EnvironmentId);

public sealed class GetDashboardQueryHandler(
    IEnvironmentRepository environmentRepository,
    IJetStreamAdapter jetStreamAdapter,
    IKvStoreAdapter kvStoreAdapter) : IUseCase<GetDashboardQuery, DashboardSummary>
{
    public async Task ExecuteAsync(GetDashboardQuery request, IOutputPort<DashboardSummary> outputPort, CancellationToken cancellationToken = default)
    {
        var env = await environmentRepository.GetByIdAsync(request.EnvironmentId, cancellationToken);
        var envHealth = new EnvironmentHealth(
            env?.ConnectionStatus.ToString() ?? "Unknown",
            env?.LastSuccessfulContact);

        var alerts = new List<DashboardAlert>();

        var kvSummary = ReadKvSummaryAsync(request.EnvironmentId, cancellationToken);

        // JetStream summary
        int streamCount = 0, consumerCount = 0, unhealthyConsumers = 0;
        long totalMessages = 0, totalBytes = 0;

        try
        {
            var streams = await jetStreamAdapter.ListStreamsAsync(request.EnvironmentId, cancellationToken);
            streamCount = streams.Count;
            totalMessages = streams.Sum(s => s.Messages);
            totalBytes = streams.Sum(s => s.Bytes);

            foreach (var stream in streams)
            {
                if (stream.ConsumerCount == 0) continue;

                var consumers = await jetStreamAdapter.ListConsumersAsync(request.EnvironmentId, stream.Name, cancellationToken);
                consumerCount += consumers.Count;

                foreach (var consumer in consumers)
                {
                    if (!consumer.IsHealthy)
                    {
                        unhealthyConsumers++;
                        var message = "Consumer is unhealthy.";
                        if (consumer.NumAckPending >= ConsumerInfo.AckPendingThreshold)
                        {
                            message += $" {consumer.NumAckPending} messages await acknowledgment (Ack Pending).";
                        }
                        if (consumer.NumRedelivered >= ConsumerInfo.RedeliveryThreshold)
                        {
                            message += $" {consumer.NumRedelivered} messages were delivered more than once (Redelivered).";
                        }
                        alerts.Add(new DashboardAlert("warning", "Consumer", $"{stream.Name}/{consumer.Name}", message));
                    }

                    if (consumer.NumPending > 1000)
                    {
                        alerts.Add(new DashboardAlert("warning", "Consumer", $"{stream.Name}/{consumer.Name}", $"{consumer.NumPending} messages await first delivery (Pending)."));
                    }
                }
            }
        }
        catch
        {
            alerts.Add(new DashboardAlert("error", "JetStream", "N/A", "Failed to retrieve JetStream data"));
        }

        KvSummary keyValue;
        try
        {
            keyValue = await kvSummary;
        }
        catch
        {
            keyValue = new KvSummary(0, 0);
            alerts.Add(new DashboardAlert("error", "KeyValue", "N/A", "Failed to retrieve KV data"));
        }

        outputPort.Success(new DashboardSummary(
            Environment: envHealth,
            JetStream: new JetStreamSummary(streamCount, consumerCount, unhealthyConsumers, totalMessages, totalBytes),
            KeyValue: keyValue,
            Alerts: alerts));
    }

    private async Task<KvSummary> ReadKvSummaryAsync(Guid environmentId, CancellationToken cancellationToken)
    {
        var buckets = await kvStoreAdapter.ListBucketsAsync(environmentId, cancellationToken);
        return new KvSummary(buckets.Count, buckets.Sum(bucket => bucket.KeyCount));
    }
}
