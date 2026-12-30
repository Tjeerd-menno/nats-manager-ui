using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Infrastructure.Persistence;
using NatsManager.Web.BackgroundServices;
using NatsManager.Web.Middleware;
using Shouldly;
using NSubstitute;
using NatsManager.Application.Modules.Environments.Commands;
using NatsManager.Domain.Modules.Auth;
using NatsManager.Domain.Modules.Common;
using NatsManager.Web.Endpoints;
using Environment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Web.Tests.Endpoints;

public sealed class EnvironmentEndpointTests : IClassFixture<NatsManagerWebAppFactory>
{
    private readonly HttpClient _client;
    private readonly NatsManagerWebAppFactory _factory;

    public EnvironmentEndpointTests(NatsManagerWebAppFactory factory)
    {
        _factory = factory;
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task EndpointHost_WithRealEnvironmentRepository_DoesNotRunPollersAlongsideRequests()
    {
        await using var factory = new NatsManagerWebAppFactory();
        await using var app = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            services.AddScoped<IEnvironmentRepository, EnvironmentRepository>()));
        using var client = app.CreateClient();
        using var response = await client.GetAsync("/api/environments", TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        app.Services.GetServices<IHostedService>()
            .Where(worker => worker is EnvironmentHealthPoller or MonitoringPoller or ClusterObservationPoller)
            .ShouldBeEmpty();
    }

    [Fact]
    public async Task DeleteEnvironment_ShouldNotGrantGlobalAccessToTheCurrentSession()
    {
        var cancellationToken = TestContext.Current.CancellationToken;
        await using var factory = new NatsManagerWebAppFactory();
        await using var app = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
        {
            services.Configure<AuthenticationOptions>(options => options.DefaultAuthenticateScheme = SessionAuthHandler.SchemeName);
            services.AddScoped<IEnvironmentRepository, EnvironmentRepository>();
            // The test factory's monitoring substitutes do not implement cache eviction.
            services.RemoveAll<IEnvironmentScopedStore>();
        }));
        using var client = app.CreateClient();
        var target = Environment.Create("Target", "nats://localhost:4222");
        var other = Environment.Create("Other", "nats://localhost:4223");
        await using (var scope = app.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var admin = await db.Users.SingleAsync(cancellationToken);
            var user = User.Create("scoped", "Scoped", admin.PasswordHash);
            var role = await db.Roles.SingleAsync(r => r.Name == Role.PredefinedNames.Operator, cancellationToken);
            db.AddRange(target, other, user, UserRoleAssignment.Create(user.Id, role.Id, target.Id, admin.Id));
            await db.SaveChangesAsync(cancellationToken);
        }

        var login = new { Username = "scoped", Password = NatsManagerWebAppFactory.BootstrapAdminPassword };
        (await client.PostAsJsonAsync("/api/auth/login", login, cancellationToken)).EnsureSuccessStatusCode();
        var otherUrl = $"/api/environments/{other.Id}";
        (await client.GetAsync(otherUrl, cancellationToken)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);

        var deletion = await client.DeleteAsync($"/api/environments/{target.Id}", cancellationToken);

        deletion.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await client.GetAsync(otherUrl, cancellationToken)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task GetEnvironments_ShouldReturn200()
    {
        var envs = new List<Environment> { Environment.Create("Test", "nats://localhost:4222") };
        _factory.EnvironmentRepository.GetPagedAsync(
            Arg.Any<int>(), Arg.Any<int>(), Arg.Any<string?>(), Arg.Any<string?>(), Arg.Any<bool>(), Arg.Any<IReadOnlyCollection<Guid>?>(), Arg.Any<CancellationToken>())
            .Returns((envs.AsReadOnly() as IReadOnlyList<Environment>, envs.Count));

        var response = await _client.GetAsync("/api/environments", TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task GetEnvironmentDetail_ShouldReturn200()
    {
        var env = Environment.Create("Test", "nats://localhost:4222");
        _factory.EnvironmentRepository.GetByIdAsync(env.Id, Arg.Any<CancellationToken>()).Returns(env);

        var response = await _client.GetAsync($"/api/environments/{env.Id}", TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task GetEnvironmentDetail_ReportsAdminRightsOnlyForTheAssignedEnvironment(bool assignedHere)
    {
        var env = Environment.Create("Test", "nats://localhost:4222");
        _factory.EnvironmentRepository.GetByIdAsync(env.Id, Arg.Any<CancellationToken>()).Returns(env);
        using var client = _factory.CreateAuthenticatedClientWithScopedRole(
            Role.PredefinedNames.Administrator, assignedHere ? env.Id : Guid.NewGuid(), Role.PredefinedNames.Operator);

        var detail = await client.GetFromJsonAsync<JsonElement>($"/api/environments/{env.Id}", TestContext.Current.CancellationToken);

        detail.GetProperty("canManageAdminSettings").GetBoolean().ShouldBe(assignedHere);
    }

    [Fact]
    public async Task TestConnection_ShouldReturn200()
    {
        var env = Environment.Create("Test", "nats://localhost:4222");
        _factory.EnvironmentRepository.GetByIdAsync(env.Id, Arg.Any<CancellationToken>()).Returns(env);
        _factory.HealthChecker.CheckHealthAsync(Arg.Any<Environment>(), Arg.Any<CancellationToken>())
            .Returns(new TestConnectionResult(true, 5, "2.10.0", true));

        var response = await _client.PostAsync(
            $"/api/environments/{env.Id}/test", null,
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Theory]
    [InlineData("server", HttpStatusCode.Conflict)]
    [InlineData("same-timestamp", HttpStatusCode.Conflict)]
    [InlineData("credentials", HttpStatusCode.Conflict)]
    [InlineData("disable", HttpStatusCode.Conflict)]
    [InlineData("delete", HttpStatusCode.NotFound)]
    [InlineData("poll", HttpStatusCode.OK)]
    public async Task TestConnection_WhenEnvironmentChangesDuringCheck_OnlyReturnsResultForSameTarget(
        string change, HttpStatusCode expected)
    {
        var ct = TestContext.Current.CancellationToken;
        await using var factory = new NatsManagerWebAppFactory();
        await using var app = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            services.AddScoped<IEnvironmentRepository, EnvironmentRepository>()));
        using var client = app.CreateClient();
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var target = Environment.Create("Test", "nats://old:4222",
            credentialType: CredentialType.UserPassword, credentialReference: "first");
        db.Environments.Add(target);
        await db.SaveChangesAsync(ct);

        // Commit the concurrent change after the HTTP request has loaded the old settings.
        var probe = new TestConnectionResult(true, 5, "2.10.0", true);
        factory.HealthChecker.CheckHealthAsync(Arg.Is<Environment>(e => e.Id == target.Id), Arg.Any<CancellationToken>())
            .Returns(async _ =>
            {
                switch (change)
                {
                    case "server":
                        target.Update(target.Name, "nats://new:4222", credentialType: target.CredentialType);
                        break;
                    case "same-timestamp":
                        await db.Environments.Where(e => e.Id == target.Id)
                            .ExecuteUpdateAsync(setters => setters.SetProperty(e => e.ServerUrl, "nats://new:4222"), ct);
                        return probe;
                    case "credentials":
                        target.Update(target.Name, target.ServerUrl, credentialType: target.CredentialType, credentialReference: "second");
                        break;
                    case "disable":
                        target.Disable();
                        break;
                    case "delete":
                        db.Environments.Remove(target);
                        break;
                    case "poll":
                        target.UpdateConnectionStatus(ConnectionStatus.Unavailable);
                        break;
                }
                await db.SaveChangesAsync(ct);
                return probe;
            });

        using var response = await client.PostAsync($"/api/environments/{target.Id}/test", null, ct);

        response.StatusCode.ShouldBe(expected);
        if (expected == HttpStatusCode.OK)
            (await response.Content.ReadFromJsonAsync<TestConnectionResult>(ct)).ShouldBe(probe);
        if (expected != HttpStatusCode.NotFound)
        {
            var saved = await db.Environments.AsNoTracking().SingleAsync(e => e.Id == target.Id, ct);
            saved.ConnectionStatus.ShouldBe(target.ConnectionStatus);
            saved.LastSuccessfulContact.ShouldBeNull();
        }
    }

    [Fact]
    public async Task TestConnection_WithScopedOperatorForMatchingEnvironment_ShouldReturn200()
    {
        var env = Environment.Create("Scoped", "nats://localhost:4222");
        using var client = _factory.CreateAuthenticatedClientWithScopedRole(Role.PredefinedNames.Operator, env.Id);
        _factory.EnvironmentRepository.GetByIdAsync(env.Id, Arg.Any<CancellationToken>()).Returns(env);
        _factory.HealthChecker.CheckHealthAsync(Arg.Any<Environment>(), Arg.Any<CancellationToken>())
            .Returns(new TestConnectionResult(true, 5, "2.10.0", true));

        var response = await client.PostAsync(
            $"/api/environments/{env.Id}/test", null,
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task TestConnection_WithScopedOperatorForDifferentEnvironment_ShouldReturn403()
    {
        var assignedEnvironmentId = Guid.NewGuid();
        var requestedEnvironmentId = Guid.NewGuid();
        using var client = _factory.CreateAuthenticatedClientWithScopedRole(Role.PredefinedNames.Operator, assignedEnvironmentId);

        var response = await client.PostAsync(
            $"/api/environments/{requestedEnvironmentId}/test", null,
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Theory]
    [InlineData(false, ",")]
    [InlineData(true, " , , ")]
    public async Task SaveEnvironment_WithoutAnySeed_ShouldRejectServerUrl(bool update, string serverUrl)
    {
        var ct = TestContext.Current.CancellationToken;
        var env = Environment.Create("Empty seeds", "nats://localhost:4222");
        _factory.EnvironmentRepository.GetByIdAsync(env.Id, Arg.Any<CancellationToken>()).Returns(env);
        var body = new { env.Name, ServerUrl = serverUrl, CredentialType = "None", IsEnabled = true };

        using var response = update
            ? await _client.PutAsJsonAsync($"/api/environments/{env.Id}", body, ct)
            : await _client.PostAsJsonAsync("/api/environments", body, ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
        json.RootElement.GetProperty("errors").GetProperty("ServerUrl").GetArrayLength().ShouldBe(1);
    }

    [Fact]
    public async Task RegisterEnvironment_WithInvalidServerUrl_ShouldReturn400ValidationProblem()
    {
        var ct = TestContext.Current.CancellationToken;
        _factory.EnvironmentRepository.ClearReceivedCalls();
        var request = new RegisterEnvironmentRequest(
            "Invalid",
            null,
            "tcp://localhost:4222",
            CredentialType.None,
            null,
            false);

        var response = await _client.PostAsJsonAsync("/api/environments", request, ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        response.Content.Headers.ContentType?.MediaType.ShouldBe("application/problem+json");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
        json.RootElement.GetProperty("title").GetString().ShouldBe("One or more validation errors occurred.");
        var serverUrlError = json.RootElement.GetProperty("errors")
            .GetProperty(nameof(RegisterEnvironmentCommand.ServerUrl))
            .EnumerateArray()
            .Single()
            .GetString();
        serverUrlError.ShouldBe("ServerUrl must be an absolute URL using one of the allowed schemes: nats://, tls://, ws://, wss://, and must not include embedded credentials.");
        await _factory.EnvironmentRepository.DidNotReceive().AddAsync(Arg.Any<Environment>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(Role.PredefinedNames.Operator, true, false, HttpStatusCode.Forbidden)]
    [InlineData(Role.PredefinedNames.Operator, false, true, HttpStatusCode.Forbidden)]
    [InlineData(Role.PredefinedNames.Operator, true, true, HttpStatusCode.OK)]
    [InlineData(Role.PredefinedNames.Administrator, true, false, HttpStatusCode.OK)]
    public async Task UpdateEnvironment_OnlyAdministratorsCanChangeProductionStatus(
        string role, bool current, bool requested, HttpStatusCode expected)
    {
        var env = Environment.Create("Test", "nats://localhost:4222", isProduction: current);
        using var client = _factory.CreateAuthenticatedClientWithScopedRole(role, env.Id);
        _factory.EnvironmentRepository.GetByIdAsync(env.Id, Arg.Any<CancellationToken>()).Returns(env);
        var request = new UpdateEnvironmentRequest(
            "Renamed", null, env.ServerUrl, CredentialType.None, null, requested, true, null, null);

        var response = await client.PutAsJsonAsync($"/api/environments/{env.Id}", request, TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(expected);
    }

    [Fact]
    public async Task UpdateEnvironment_WhenOperatorChangesMonitoringUrl_ShouldReturn403()
    {
        var client = _factory.CreateAuthenticatedClient(NatsManager.Domain.Modules.Auth.Role.PredefinedNames.Operator);
        var env = Environment.Create("Test", "nats://localhost:4222");
        env.UpdateMonitoringSettings("http://localhost:8222", 30);
        _factory.EnvironmentRepository.ClearReceivedCalls();
        _factory.EnvironmentRepository.GetByIdAsync(env.Id, Arg.Any<CancellationToken>()).Returns(env);
        var request = new UpdateEnvironmentRequest(
            "Test",
            null,
            "nats://localhost:4222",
            CredentialType.None,
            null,
            false,
            true,
            "http://localhost:8223",
            30);

        var response = await client.PutAsJsonAsync(
            $"/api/environments/{env.Id}", request,
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        await _factory.EnvironmentRepository.DidNotReceive().UpdateAsync(Arg.Any<Environment>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task UpdateEnvironment_WhenOperatorKeepsMonitoringUrl_ShouldReturn200()
    {
        var client = _factory.CreateAuthenticatedClient(NatsManager.Domain.Modules.Auth.Role.PredefinedNames.Operator);
        var env = Environment.Create("Test", "nats://localhost:4222");
        env.UpdateMonitoringSettings("http://localhost:8222", 30);
        _factory.EnvironmentRepository.ClearReceivedCalls();
        _factory.EnvironmentRepository.GetByIdAsync(env.Id, Arg.Any<CancellationToken>()).Returns(env);
        _factory.EnvironmentRepository.ExistsWithNameAsync("Test", env.Id, Arg.Any<CancellationToken>()).Returns(false);
        var request = new UpdateEnvironmentRequest(
            "Test",
            null,
            "nats://localhost:4222",
            CredentialType.None,
            null,
            false,
            true,
            " http://localhost:8222 ",
            30);

        var response = await client.PutAsJsonAsync(
            $"/api/environments/{env.Id}", request,
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task RegisterEnvironment_WhenAdministratorSetsMonitoring_ShouldStoreSettings()
    {
        _factory.EnvironmentRepository.ClearReceivedCalls();

        var response = await _client.PostAsJsonAsync(
            "/api/environments", CreateRegisterRequest("Monitored", "http://localhost:8222", 15),
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        await _factory.EnvironmentRepository.Received(1).AddAsync(
            Arg.Is<Environment>(environment =>
                environment.Name == "Monitored"
                && environment.MonitoringUrl == "http://localhost:8222"
                && environment.MonitoringPollingIntervalSeconds == 15),
            Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(Role.PredefinedNames.Operator, HttpStatusCode.Forbidden)]
    [InlineData(Role.PredefinedNames.Administrator, HttpStatusCode.Created)]
    public async Task RegisterEnvironment_OnlyAdministratorsCanSetProductionStatus(string role, HttpStatusCode expected)
    {
        using var client = _factory.CreateAuthenticatedClient(role);
        var request = new RegisterEnvironmentRequest("Production", null, "nats://localhost:4222", CredentialType.None, null, true);

        var response = await client.PostAsJsonAsync("/api/environments", request, TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(expected);
    }

    [Fact]
    public async Task RegisterEnvironment_WhenOperatorSetsMonitoringUrl_ShouldReturn403()
    {
        using var client = _factory.CreateAuthenticatedClient(Role.PredefinedNames.Operator);
        _factory.EnvironmentRepository.ClearReceivedCalls();

        var response = await client.PostAsJsonAsync(
            "/api/environments", CreateRegisterRequest("Monitored", "http://localhost:8222", null),
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        await _factory.EnvironmentRepository.DidNotReceive().AddAsync(Arg.Any<Environment>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("  ")]
    public async Task RegisterEnvironment_WhenOperatorLeavesMonitoringUrlEmpty_ShouldReturn201(string? monitoringUrl)
    {
        using var client = _factory.CreateAuthenticatedClient(Role.PredefinedNames.Operator);

        var response = await client.PostAsJsonAsync(
            "/api/environments", CreateRegisterRequest("Unmonitored", monitoringUrl, null),
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
    }

    [Theory]
    [InlineData("nats://localhost:8222", null)]
    [InlineData("http://localhost:8222", 4)]
    [InlineData("http://localhost:8222", 301)]
    public async Task RegisterEnvironment_WithInvalidMonitoringSettings_ShouldReturn400(string monitoringUrl, int? pollingIntervalSeconds)
    {
        _factory.EnvironmentRepository.ClearReceivedCalls();

        var response = await _client.PostAsJsonAsync(
            "/api/environments", CreateRegisterRequest("Invalid", monitoringUrl, pollingIntervalSeconds),
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        await _factory.EnvironmentRepository.DidNotReceive().AddAsync(Arg.Any<Environment>(), Arg.Any<CancellationToken>());
    }

    private static object CreateRegisterRequest(string name, string? monitoringUrl, int? pollingIntervalSeconds) => new
    {
        Name = name,
        ServerUrl = "nats://localhost:4222",
        CredentialType = CredentialType.None,
        IsProduction = false,
        MonitoringUrl = monitoringUrl,
        MonitoringPollingIntervalSeconds = pollingIntervalSeconds
    };
}
