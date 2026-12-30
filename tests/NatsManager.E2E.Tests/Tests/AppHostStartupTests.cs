using Aspire.Hosting;
using Microsoft.Extensions.Hosting;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

[Collection(SerialCollection.Name)]
public sealed class AppHostStartupTests
{
    [Fact]
    public async Task BrowserStack_UsesSqliteAndOnlyNeedsNats()
    {
        await using var builder = await AppHostFixture.CreateBuilderAsync(TestContext.Current.CancellationToken);
        Assert.Equal("Sqlite", builder.Configuration["DATABASE_PROVIDER"]);
        Assert.Equal("nats", Assert.Single(builder.Resources.OfType<ContainerResource>().Select(r => r.Name)));
    }

    [Fact]
    public async Task ExpiringBudget_InterruptsBlockedHostStart()
    {
        var blocker = new BlockedStartup();
        using var host = CreateHost(blocker);
        using var budget = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        var startup = AppHostFixture.StartResourcesAsync(host, budget.Token);
        try
        {
            var token = await blocker.Started.Task.WaitAsync(TimeSpan.FromSeconds(5), budget.Token);
            await budget.CancelAsync();
            Assert.True(token.IsCancellationRequested, "Host startup did not receive cancellation.");
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => startup.WaitAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken));
        }
        finally
        {
            blocker.Release.TrySetResult();
        }
    }

    [Fact]
    public async Task ExpiringBudget_IdentifiesStalledNatsBeforeBackendStartup()
    {
        using var host = CreateHost();
        var notifications = host.Services.GetRequiredService<ResourceNotificationService>();
        await notifications.PublishUpdateAsync(new ContainerResource("nats"),
            snapshot => snapshot with { State = KnownResourceStates.Starting });
        using var budget = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);

        var startup = AppHostFixture.StartResourcesAsync(host, budget.Token);
        Assert.False(startup.IsCompleted);
        await budget.CancelAsync();

        var error = await Assert.ThrowsAnyAsync<OperationCanceledException>(() => startup)
            .WaitAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
        Assert.Contains("nats=Starting", error.Message);
    }

    [Theory]
    [InlineData("nats")]
    [InlineData("backend")]
    [InlineData("frontend")]
    public async Task FailedDependency_ReportsResourceInsteadOfWaitingForTimeout(string failed)
    {
        using var host = CreateHost();
        var notifications = host.Services.GetRequiredService<ResourceNotificationService>();
        using var budget = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        budget.CancelAfter(TimeSpan.FromSeconds(5));
        await notifications.PublishUpdateAsync(new ContainerResource(failed),
            snapshot => snapshot with { State = KnownResourceStates.FailedToStart });

        var error = await Assert.ThrowsAsync<DistributedApplicationException>(() =>
            AppHostFixture.StartResourcesAsync(host, budget.Token));
        Assert.Contains(failed, error.Message);
    }

    [Fact]
    public async Task UnresponsiveHost_DisposalFailsWhenItsBudgetExpires()
    {
        var host = new BlockedDisposal();
        try
        {
            var dispose = AppHostFixture.DisposeHostAsync(host, TimeSpan.Zero);
            await Assert.ThrowsAsync<TimeoutException>(() => dispose)
                .WaitAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
            Assert.True(host.DisposalStarted);
        }
        finally
        {
            host.Release.TrySetResult();
        }
    }

    private sealed class BlockedDisposal : IAsyncDisposable
    {
        public bool DisposalStarted { get; private set; }
        public TaskCompletionSource Release { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public ValueTask DisposeAsync()
        {
            DisposalStarted = true;
            return new(Release.Task);
        }
    }

    private static IHost CreateHost(IHostedService? service = null)
    {
        var builder = Host.CreateEmptyApplicationBuilder(null);
        builder.Services.AddSingleton<ResourceLoggerService>();
        builder.Services.AddSingleton<ResourceNotificationService>();
        builder.Services.Configure<ResourceNotificationServiceOptions>(o => o.DefaultWaitBehavior = WaitBehavior.StopOnResourceUnavailable);
        if (service != null) builder.Services.AddSingleton(service);
        return builder.Build();
    }

    private sealed class BlockedStartup : IHostedService
    {
        public TaskCompletionSource<CancellationToken> Started { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Release { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public Task StartAsync(CancellationToken cancellationToken)
        {
            Started.SetResult(cancellationToken);
            return Release.Task;
        }

        public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
    }
}
