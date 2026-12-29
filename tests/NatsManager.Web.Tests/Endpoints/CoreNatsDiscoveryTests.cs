using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using NATS.Client.Core;
using NatsManager.Application.Modules.CoreNats.Ports;
using NatsManager.Infrastructure.Configuration;
using NatsManager.Infrastructure.Nats;
using NatsManager.Infrastructure.Persistence;
using NSubstitute;
using Shouldly;
using NatsEnvironment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Web.Tests.Endpoints;

public sealed class CoreNatsDiscoveryTests
{
    [Theory]
    [InlineData(null, "https://localhost:8222")]
    [InlineData("https://shared.test", "https://shared.test")]
    public async Task Discovery_PrefersEnvironmentMonitorAndFallsBackOnlyWhenUnset(string? sharedUrl, string fallback)
    {
        var ct = TestContext.Current.CancellationToken;
        var first = NatsEnvironment.Create("first", "nats://one.test:4222");
        var second = NatsEnvironment.Create("second", "nats://two.test:4222");
        first.UpdateMonitoringSettings("http://one.test:8222/", 30);
        second.UpdateMonitoringSettings("http://two.test:8223/nats", 30);
        await using var connection = new NatsConnection(new NatsOpts { Url = "nats://localhost:4222" });
        await using var factory = new NatsManagerWebAppFactory();
        factory.ConnectionFactory.GetConnectionAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns(connection);
        using var monitor = new RecordingMonitor();
        var clients = Substitute.For<IHttpClientFactory>();
        clients.CreateClient(Arg.Any<string>()).Returns(_ => new HttpClient(monitor, disposeHandler: false));
        await using var app = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
        {
            services.Configure<CoreNatsMonitoringOptions>(options => options.BaseUrl = sharedUrl);
            services.AddSingleton(clients);
            services.AddSingleton<ICoreNatsAdapter, CoreNatsAdapter>();
        }));
        using var client = app.CreateClient();
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(first, second);
        await db.SaveChangesAsync(ct);
        foreach (var environment in new[] { first, second })
        {
            var path = $"/api/environments/{environment.Id}/core-nats";
            (await client.GetAsync($"{path}/subjects", ct)).EnsureSuccessStatusCode();
            (await client.GetAsync($"{path}/clients", ct)).EnsureSuccessStatusCode();
        }

        first.UpdateMonitoringSettings(null, null);
        await db.SaveChangesAsync(ct);
        var subjects = $"/api/environments/{first.Id}/core-nats/subjects";
        (await client.GetAsync(subjects, ct)).EnsureSuccessStatusCode();

        first.UpdateMonitoringSettings("https://user@one.test:8222", 30);
        await db.SaveChangesAsync(ct);
        using var rejected = await client.GetAsync(subjects, ct);
        rejected.Headers.GetValues("X-Subjects-Source").Single().ShouldBe("unavailable");

        first.UpdateMonitoringSettings(null, null);
        first.Disable();
        await db.SaveChangesAsync(ct);
        using var disabled = await client.GetAsync(subjects, ct);
        disabled.Headers.GetValues("X-Subjects-Source").Single().ShouldBe("unavailable");

        monitor.Requests.ShouldBe(new[]
        {
            "http://one.test:8222/subsz?subs=1", "http://one.test:8222/connz",
            "http://two.test:8223/nats/subsz?subs=1", "http://two.test:8223/nats/connz", $"{fallback}/subsz?subs=1"
        });
    }

    private sealed class RecordingMonitor : HttpMessageHandler
    {
        public List<string> Requests { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests.Add(request.RequestUri!.AbsoluteUri);
            return Task.FromResult(new HttpResponseMessage { Content = new StringContent("""{"subscriptions":[],"connections":[]}""") });
        }
    }
}
