using Environment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Infrastructure.Tests.Nats;

internal sealed class MonitoringHttpFixture(Func<HttpRequestMessage, HttpResponseMessage> handler) : IHttpClientFactory
{
    private readonly HttpClient _client = new(new DelegateHandler(handler));

    public HttpClient CreateClient(string name) => _client;

    public static Environment CreateEnvironment()
    {
        var environment = Environment.Create("test", "nats://localhost:4222");
        environment.UpdateMonitoringSettings("http://localhost:8222", 30);
        return environment;
    }

    private sealed class DelegateHandler(Func<HttpRequestMessage, HttpResponseMessage> handler) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(handler(request));
    }
}
