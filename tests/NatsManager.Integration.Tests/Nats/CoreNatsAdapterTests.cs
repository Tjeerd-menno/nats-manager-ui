using System.Net;
using System.Net.Sockets;
using Microsoft.Extensions.Options;
using NATS.Client.Core;
using NatsManager.Application.Modules.CoreNats.Models;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Infrastructure.Configuration;
using NatsManager.Infrastructure.Nats;
using NatsManager.Integration.Tests.Infrastructure;

namespace NatsManager.Integration.Tests.Nats;

public sealed class CoreNatsAdapterTests(NatsFixture fixture) : NatsIntegrationTestBase(fixture)
{
    private StaticEnvironmentConnectionResolver Resolver => new(new EnvironmentConnectionInfo(NatsUrl, "Integration Test", true));

    private CoreNatsAdapter CreateAdapter(IHttpClientFactory? monitoring = null)
    {
        var options = Options.Create(new CoreNatsMonitoringOptions
        {
            BaseUrl = monitoring is null ? null : "https://monitor.example.test/nats/"
        });
        var factory = monitoring ?? new DefaultHttpClientFactory();
        return new CoreNatsAdapter(ConnectionFactory, factory, options, NullLogger<CoreNatsAdapter>(), Resolver);
    }

    [Fact]
    public async Task GetServerInfoAsync_ShouldReturnServerInfo()
    {
        var adapter = CreateAdapter();

        var info = await adapter.GetServerInfoAsync(EnvironmentId, TestContext.Current.CancellationToken);

        info.ShouldNotBeNull();
        info!.Version.ShouldNotBeNullOrEmpty();
        info.Port.ShouldBeGreaterThan(0);
    }

    [Fact]
    public async Task PublishAsync_ShouldNotThrow()
    {
        var adapter = CreateAdapter();

        var act = () => adapter.PublishAsync(EnvironmentId, "test.subject", "hello"u8.ToArray(),
            cancellationToken: TestContext.Current.CancellationToken);

        await Should.NotThrowAsync(act);
    }

    [Fact]
    public async Task PublishAsync_WithHeaders_ShouldNotThrow()
    {
        var adapter = CreateAdapter();
        var headers = new Dictionary<string, string> { ["X-Test"] = "value" };

        var act = () => adapter.PublishAsync(EnvironmentId, "test.subject", "hello"u8.ToArray(), headers,
            cancellationToken: TestContext.Current.CancellationToken);

        await Should.NotThrowAsync(act);
    }

    [Fact]
    public async Task SubscribeAsync_WhenMessagePublished_YieldsMessage()
    {
        var adapter = CreateAdapter();
        var subject = $"test.subscribe.{Guid.NewGuid():N}";
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        cts.CancelAfter(TimeSpan.FromSeconds(10));
        var connection = (NatsConnection)await ConnectionFactory.GetConnectionAsync(EnvironmentId, cts.Token);
        await using var enumerator = adapter.SubscribeAsync(EnvironmentId, subject, cts.Token)
            .GetAsyncEnumerator(cts.Token);

        var next = enumerator.MoveNextAsync().AsTask();
        await connection.PingAsync(cts.Token);
        await adapter.PublishAsync(EnvironmentId, subject, "hello"u8.ToArray(), cancellationToken: cts.Token);

        var yielded = await next.WaitAsync(cts.Token);

        yielded.ShouldBeTrue();
        enumerator.Current.Subject.ShouldBe(subject);
        enumerator.Current.PayloadBase64.ShouldBe(Convert.ToBase64String("hello"u8.ToArray()));
        enumerator.Current.IsBinary.ShouldBeFalse();
        enumerator.Current.Headers.ShouldBeEmpty();
        enumerator.Current.ReplyTo.ShouldBeNull();

        byte[] binary = [0xff, 0x00, 0x80];
        var headers = new Dictionary<string, string> { ["X-Order"] = "42" };
        await adapter.PublishAsync(EnvironmentId, subject, binary, headers, $"{subject}.reply", cts.Token);

        (await enumerator.MoveNextAsync().AsTask().WaitAsync(cts.Token)).ShouldBeTrue();
        var message = enumerator.Current;
        message.IsBinary.ShouldBeTrue();
        message.PayloadSize.ShouldBe(binary.Length);
        message.PayloadBase64.ShouldBe(Convert.ToBase64String(binary));
        message.Headers["x-order"].ShouldBe("42");
        message.ReplyTo.ShouldBe($"{subject}.reply");
    }

    [Fact]
    public async Task SubscribeAsync_WhenCancelledDuringConnect_StopsWaitingAndReleasesEnvironment()
    {
        var ct = TestContext.Current.CancellationToken;
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var resolver = new StaticEnvironmentConnectionResolver(new EnvironmentConnectionInfo(
            $"nats://{listener.LocalEndpoint}", "Connecting", true));
        await using var factory = new NatsConnectionFactory(resolver, NullLogger<NatsConnectionFactory>());
        var adapter = new CoreNatsAdapter(factory, new DefaultHttpClientFactory(),
            Options.Create(new CoreNatsMonitoringOptions()), NullLogger<CoreNatsAdapter>(), resolver);
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);

        // Accept TCP but withhold the NATS INFO frame to keep the handshake in flight.
        var first = adapter.SubscribeAsync(EnvironmentId, "test.cancel.connect", cts.Token)
            .FirstAsync(cts.Token).AsTask();
        using var peer = await listener.AcceptTcpClientAsync(ct).AsTask().WaitAsync(TimeSpan.FromSeconds(10), ct);
        first.IsCompleted.ShouldBeFalse();

        var pending = first.WaitAsync(TimeSpan.FromSeconds(5), ct);
        await cts.CancelAsync();

        await Should.ThrowAsync<OperationCanceledException>(() => pending);
        await factory.RemoveConnectionAsync(EnvironmentId, ct).WaitAsync(TimeSpan.FromSeconds(5), ct);
    }

    [Fact]
    public async Task SubscribeAsync_WithAlreadyCancelledToken_ThrowsBeforeReading()
    {
        var adapter = CreateAdapter();
        await ConnectionFactory.GetConnectionAsync(EnvironmentId, TestContext.Current.CancellationToken);
        var cancelled = new CancellationToken(canceled: true);
        await using var enumerator = adapter.SubscribeAsync(EnvironmentId, "test.cancelled", cancelled)
            .GetAsyncEnumerator(cancelled);

        await Should.ThrowAsync<OperationCanceledException>(() =>
            enumerator.MoveNextAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(5)));
    }

    [Fact]
    public async Task SubscribeAsync_WhenCancelled_StopsEnumeration()
    {
        var adapter = CreateAdapter();
        var subject = $"test.cancel.{Guid.NewGuid():N}";
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        cts.CancelAfter(TimeSpan.FromSeconds(15));
        var connection = (NatsConnection)await ConnectionFactory.GetConnectionAsync(EnvironmentId, cts.Token);
        await using var enumerator = adapter.SubscribeAsync(EnvironmentId, subject, cts.Token)
            .GetAsyncEnumerator(cts.Token);

        var first = enumerator.MoveNextAsync().AsTask();
        await connection.PingAsync(cts.Token);
        await adapter.PublishAsync(EnvironmentId, subject, "ready"u8.ToArray(), cancellationToken: cts.Token);
        (await first.WaitAsync(cts.Token)).ShouldBeTrue();
        enumerator.Current.Subject.ShouldBe(subject);

        var next = enumerator.MoveNextAsync().AsTask();
        next.IsCompleted.ShouldBeFalse();
        cts.IsCancellationRequested.ShouldBeFalse();
        await cts.CancelAsync();

        await Should.ThrowAsync<OperationCanceledException>(async () =>
            await next.WaitAsync(TimeSpan.FromSeconds(5)));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("http://localhost:18222/nats/")]
    public async Task Monitoring_UsesHttpsUnlessExplicitlyConfigured(string? baseUrl)
    {
        using var monitoring = new MonitoringResponse("""{"subscriptions":[],"connections":[]}""");
        var options = Options.Create(new CoreNatsMonitoringOptions { BaseUrl = baseUrl, DefaultPort = 18223 });
        var adapter = new CoreNatsAdapter(ConnectionFactory, monitoring, options, NullLogger<CoreNatsAdapter>(), Resolver);
        var expected = baseUrl ?? $"https://{new Uri(NatsUrl).Host}:18223/";
        var ct = TestContext.Current.CancellationToken;

        var result = await adapter.ListSubjectsAsync(EnvironmentId, ct);
        result.IsMonitoringAvailable.ShouldBeTrue();
        monitoring.RequestUri.ShouldBe(new Uri(expected + "subsz?subs=1"));
        await adapter.ListClientsAsync(EnvironmentId, ct);
        monitoring.RequestUri.ShouldBe(new Uri(expected + "connz"));
    }

    [Fact]
    public async Task Monitoring_WhenHttpsFails_DoesNotRetryOverHttp()
    {
        using var monitoring = new MonitoringResponse(null);
        var adapter = new CoreNatsAdapter(ConnectionFactory, monitoring,
            Options.Create(new CoreNatsMonitoringOptions()), NullLogger<CoreNatsAdapter>(), Resolver);

        var result = await adapter.ListSubjectsAsync(EnvironmentId, TestContext.Current.CancellationToken);

        result.IsMonitoringAvailable.ShouldBeFalse();
        monitoring.RequestCount.ShouldBe(1);
        monitoring.RequestUri!.Scheme.ShouldBe(Uri.UriSchemeHttps);
    }

    [Fact]
    public async Task ListClientsAsync_ShouldSortConnectionsAndMapLegacyCounters()
    {
        using var monitoring = new MonitoringResponse("""
            {"connections":[
              {"cid":42,"name":"writer","account":"production","ip":"127.0.0.1","port":4242,
               "in_msgs":3,"out_msgs":4,"in_bytes":5000000000,"out_bytes":6000000000,"uptime":"1h2m3s"},
              {"id":7,"acc":"development"},
              {}
            ]}
            """);

        var clients = await CreateAdapter(monitoring).ListClientsAsync(EnvironmentId, TestContext.Current.CancellationToken);

        monitoring.RequestUri.ShouldBe(new Uri("https://monitor.example.test/nats/connz"));
        clients.ShouldBe([
            new NatsClientInfo(0, "unnamed-client-0", null, "", 0, 0, 0, 0, 0, TimeSpan.Zero),
            new NatsClientInfo(7, "unnamed-client-7", "development", "", 0, 0, 0, 0, 0, TimeSpan.Zero),
            new NatsClientInfo(42, "writer", "production", "127.0.0.1", 4242, 3, 4,
                5000000000, 6000000000, new TimeSpan(1, 2, 3))
        ]);
    }

    [Theory]
    [InlineData("subscriptions_list")]
    [InlineData("subscriptions")]
    [InlineData("subslist")]
    public async Task ListSubjectsAsync_ShouldGroupPublicSubscriptionsByExactSubject(string field)
    {
        using var monitoring = new MonitoringResponse($$"""
            {"{{field}}":[
              {"subject":"orders.*"},{"subject":"$SYS.>"},{"subject":"_INBOX.reply"},
              {"subject":"Orders.*"},{"subject":"orders.*"},{"subject":null},{}
            ]}
            """);

        var result = await CreateAdapter(monitoring).ListSubjectsAsync(EnvironmentId, TestContext.Current.CancellationToken);

        monitoring.RequestUri.ShouldBe(new Uri("https://monitor.example.test/nats/subsz?subs=1"));
        result.IsMonitoringAvailable.ShouldBeTrue();
        result.Subjects.ShouldBe([new NatsSubjectInfo("Orders.*", 1), new NatsSubjectInfo("orders.*", 2)]);
    }

    [Theory]
    [InlineData("{}", true)]
    [InlineData("not JSON", false)]
    public async Task ListSubjectsAsync_ShouldDistinguishEmptyFromUnavailableMonitoring(string response, bool available)
    {
        using var monitoring = new MonitoringResponse(response);

        var result = await CreateAdapter(monitoring).ListSubjectsAsync(EnvironmentId, TestContext.Current.CancellationToken);

        result.IsMonitoringAvailable.ShouldBe(available);
        result.Subjects.ShouldBeEmpty();
    }

    private sealed class MonitoringResponse(string? json) : HttpMessageHandler, IHttpClientFactory
    {
        public int RequestCount { get; private set; }
        public Uri? RequestUri { get; private set; }

        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            RequestCount++;
            RequestUri = request.RequestUri;
            if (json is null)
                throw new HttpRequestException("Monitoring unavailable.");
            return Task.FromResult(new HttpResponseMessage { Content = new StringContent(json) });
        }
    }

    [Fact]
    public async Task ListSubjectsAsync_ShouldReturnResult()
    {
        var adapter = CreateAdapter();

        var result = await adapter.ListSubjectsAsync(EnvironmentId, TestContext.Current.CancellationToken);

        result.ShouldNotBeNull();
        // Monitoring may or may not be available in test environment
        // but result should never be null
    }

    [Fact]
    public async Task ListClientsAsync_ShouldReturnList()
    {
        var adapter = CreateAdapter();

        var clients = await adapter.ListClientsAsync(EnvironmentId, TestContext.Current.CancellationToken);

        clients.ShouldNotBeNull();
    }
}

/// <summary>Simple IHttpClientFactory that always creates a new HttpClient.</summary>
internal sealed class DefaultHttpClientFactory : IHttpClientFactory
{
    public System.Net.Http.HttpClient CreateClient(string name) => new();
}
