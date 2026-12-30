using System.Net;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

public sealed class FrontendReadinessTests
{
    [Fact]
    public async Task ExpiredStartupBudget_CancelsWithoutSendingARequest()
    {
        var handler = new StartupHandler();
        using var client = new HttpClient(handler) { BaseAddress = new Uri("http://localhost/") };
        var cancelled = new CancellationToken(canceled: true);

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            AppHostFixture.WaitForFrontendReadyAsync(client, cancelled));

        Assert.Equal(0, handler.Requests);
    }

    [Fact]
    public async Task InvalidProbeConfiguration_FailsWithoutRetrying()
    {
        using var client = new HttpClient(new StartupHandler());
        using var budget = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        budget.CancelAfter(TimeSpan.FromSeconds(10));

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            AppHostFixture.WaitForFrontendReadyAsync(client, budget.Token));
    }

    [Fact]
    public async Task UnavailableFrontend_IsRetriedUntilSuccessful()
    {
        var handler = new StartupHandler();
        using var client = new HttpClient(handler) { BaseAddress = new Uri("http://localhost/") };
        using var budget = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        budget.CancelAfter(TimeSpan.FromSeconds(10));

        await AppHostFixture.WaitForFrontendReadyAsync(client, budget.Token);

        Assert.Equal(2, handler.Requests);
    }

    private sealed class StartupHandler : HttpMessageHandler
    {
        public int Requests { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests++;
            return Task.FromResult(new HttpResponseMessage(Requests == 1 ? HttpStatusCode.ServiceUnavailable : HttpStatusCode.OK));
        }
    }
}
