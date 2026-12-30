using Aspire.Hosting;
using Aspire.Hosting.Testing;
using Microsoft.Extensions.Hosting;
using NatsManager.E2E.Tests.Infrastructure;

// Every test has its own browser context and registers its own uniquely named environment, so
// tests can share the stack. A test that depends on state it does not own belongs in
// SerialCollection. The conservative algorithm runs no more than MaxThreads tests at once.
[assembly: Xunit.v3.Parallelization(
    Mode = Xunit.Sdk.ParallelMode.All,
    MaxThreads = 4,
    Algorithm = Xunit.Sdk.ParallelAlgorithm.Conservative)]
[assembly: AssemblyFixture(typeof(AppHostFixture))]

namespace NatsManager.E2E.Tests.Infrastructure;

/// <summary>
/// Tests that read state shared by the whole stack, such as a page of the audit log. xUnit runs
/// this collection on its own, not beside the parallel tests.
/// </summary>
[CollectionDefinition(Name, DisableParallelization = true)]
public sealed class SerialCollection
{
    public const string Name = "Serial";
}

/// <summary>
/// Assembly-level fixture that starts the Aspire distributed application once for all E2E tests.
/// Provides URLs for the backend API and frontend dev server.
/// </summary>
public sealed class AppHostFixture : IAsyncDisposable
{
    private static readonly TimeSpan StartupTimeout = TimeSpan.FromMinutes(5);
    private const string NatsUsername = "nats";
    private const string NatsPassword = "Nats123!";
    public const string BootstrapAdminUsername = "admin";
    public const string BootstrapAdminPassword = "Admin123!";
    public const string EncryptionKey = "JFar2auhLPoLfMvwy62dhRltrwY3EEPmFJ1svc17pn0=";

    private readonly Lazy<Task> startup;
    private readonly string dbPath = Path.Combine(Path.GetTempPath(), $"natsmanager-e2e-{Guid.NewGuid():N}.db");
    private IAsyncDisposable? host;

    // Isolated fixture tests can run without Aspire. All browser tests share one startup.
    public AppHostFixture() => startup = new(StartAsync);

    public Task EnsureStartedAsync() => startup.Value;

    public string ProductionWebRoot { get; } = Path.Combine(AppContext.BaseDirectory, "production-ui");
    public string FrontendDirectory { get; private set; } = string.Empty;
    public string FrontendUrl { get; private set; } = string.Empty;
    public string BackendUrl { get; private set; } = string.Empty;

    /// <summary>
    /// The Aspire NATS endpoint with any embedded credentials removed, e.g.
    /// <c>nats://localhost:34735</c>. The backend rejects server URLs that carry
    /// credentials in the userinfo component (see <c>ServerUrlValidation</c>), so this is the
    /// form both the API harness and the Playwright "Server URL" form fills must use.
    /// </summary>
    public string NatsUrl { get; private set; } = string.Empty;

    /// <summary>
    /// The credentials Aspire configured on the NATS container, in the
    /// <c>user:password</c> form the backend stores for <c>CredentialType.UserPassword</c>.
    /// Null when the container runs without authentication.
    /// </summary>
    public string? NatsCredential { get; private set; }

    internal static Task<IDistributedApplicationTestingBuilder> CreateBuilderAsync(CancellationToken ct)
        => DistributedApplicationTestingBuilder.CreateAsync<Projects.NatsManager_AppHost>(
            args: [
                "--OPENIDENTITYSTACK_ENABLED=false",
                "--DATABASE_PROVIDER=Sqlite",
                $"--Parameters:bootstrap-admin-username={BootstrapAdminUsername}",
                $"--Parameters:bootstrap-admin-password={BootstrapAdminPassword}",
                $"--Parameters:nats-username={NatsUsername}",
                $"--Parameters:nats-password={NatsPassword}",
                $"--Parameters:backend-encryption-key={EncryptionKey}"
            ],
            configureBuilder: (appOptions, _) => appOptions!.DisableDashboard = true,
            cancellationToken: ct);

    private async Task StartAsync()
    {
        using var budget = new CancellationTokenSource(StartupTimeout);
        try
        {
            await StartAsync(budget.Token);
        }
        catch (OperationCanceledException ex) when (budget.IsCancellationRequested)
        {
            throw new TimeoutException($"Aspire browser startup exceeded {StartupTimeout}. {ex.Message}", ex);
        }
    }

    private async Task StartAsync(CancellationToken ct)
    {
        var appHost = await CreateBuilderAsync(ct).WaitAsync(ct);
        host = appHost;

        // Isolate each run from streams left in the persistent AppHost container.
        var nats = appHost.Resources.OfType<ContainerResource>().Single(r => r.Name == "nats");
        appHost.CreateResourceBuilder(nats).WithLifetime(ContainerLifetime.Session);

        FrontendDirectory = Path.Combine(appHost.AppHostDirectory, "..", "NatsManager.Frontend");
        Directory.CreateDirectory(ProductionWebRoot);

        // Inject ephemeral SQLite path into the backend project resource
        var backendResource = appHost.Resources.Single(r => r.Name == "backend");
        backendResource.Annotations.Add(new EnvironmentCallbackAnnotation(context =>
        {
            context.EnvironmentVariables["Database__Provider"] = "Sqlite";
            context.EnvironmentVariables["ConnectionStrings__DefaultConnection"] = $"Data Source={dbPath}";
            context.EnvironmentVariables["BootstrapAdmin__Username"] = BootstrapAdminUsername;
            context.EnvironmentVariables["BootstrapAdmin__Password"] = BootstrapAdminPassword;
            context.EnvironmentVariables["Encryption__Key"] = EncryptionKey;
            context.EnvironmentVariables["ASPNETCORE_WEBROOT"] = ProductionWebRoot;
            context.EnvironmentVariables["ASPNETCORE_ENVIRONMENT"] = "Testing";

            // Keep antiforgery enabled to exercise the header flow in both the API harness and the browser.
            // Rate limiting is the one protection this suite cannot run with: the login
            // policy permits 5 attempts per minute per client IP, and every test here
            // authenticates at least once from the same address. It is covered instead by
            // WebSecurityPipelineTests.LoginEndpoint_AfterExceedingPermitLimit_ShouldReturn429.
            context.EnvironmentVariables["Security__EnableRateLimiting"] = "false";

            // The Aspire test host serves the backend over plain HTTP.
            context.EnvironmentVariables["Security__EnableHttpsRedirection"] = "false";

            // Quieten the backend. At Information the EF command logger emits every SQL
            // statement, which produced >10,000 lines of captured stdout on the first CI
            // run — enough to push the actual test failures out of the retrievable log.
            context.EnvironmentVariables["Logging__LogLevel__Default"] = "Warning";
            context.EnvironmentVariables["Logging__LogLevel__Microsoft.AspNetCore"] = "Warning";
            context.EnvironmentVariables["Logging__LogLevel__Microsoft.EntityFrameworkCore"] = "Warning";
        }));

        var app = await appHost.BuildAsync(ct).WaitAsync(ct);
        host = app;
        await StartResourcesAsync(app, ct);

        using var backendClient = app.CreateHttpClient("backend");
        BackendUrl = backendClient.BaseAddress?.ToString().TrimEnd('/')
            ?? throw new InvalidOperationException("Backend URL not found.");

        using var frontendClient = app.CreateHttpClient("frontend");
        FrontendUrl = frontendClient.BaseAddress?.ToString().TrimEnd('/')
            ?? throw new InvalidOperationException("Frontend URL not found.");

        // Resolve NATS connection URL for test environment registration. Aspire hands back
        // `nats://<user>:<password>@host:port`, but the backend refuses to store a server URL
        // with embedded credentials, so split it into the URL and a UserPassword credential.
        var natsConnectionString = await app.GetConnectionStringAsync("nats", ct)
            ?? throw new InvalidOperationException("NATS connection string not found.");
        (NatsUrl, NatsCredential) = SplitNatsConnectionString(natsConnectionString);

        // Poll until the Vite dev server is actually serving content
        await WaitForFrontendReadyAsync(ct);
    }

    internal static async Task StartResourcesAsync(IHost host, CancellationToken ct)
    {
        var resources = host.Services.GetRequiredService<ResourceNotificationService>();
        string[] names = ["nats", "backend", "frontend"];
        using var pending = CancellationTokenSource.CreateLinkedTokenSource(ct);
        try
        {
            await host.StartAsync(ct).WaitAsync(ct);
            // A failed dependency can leave its dependants waiting indefinitely.
            var waits = names.Select(name =>
                resources.WaitForResourceHealthyAsync(name, WaitBehavior.StopOnResourceUnavailable, pending.Token));
            await foreach (var ready in Task.WhenEach(waits).WithCancellation(ct))
                await ready;
        }
        catch (OperationCanceledException ex) when (ct.IsCancellationRequested)
        {
            var states = names.Select(name => resources.TryGetCurrentState(name, out var current)
                ? $"{name}={current.Snapshot.State?.Text}" : $"{name}=unknown");
            throw new OperationCanceledException($"Aspire startup cancelled ({string.Join(", ", states)}).", ex, ct);
        }
        finally
        {
            await pending.CancelAsync();
        }
    }

    internal static Task DisposeHostAsync(IAsyncDisposable host, TimeSpan timeout)
        => host.DisposeAsync().AsTask().WaitAsync(timeout);

    public async ValueTask DisposeAsync()
    {
        try
        {
            if (host is not null)
                await DisposeHostAsync(host, TimeSpan.FromSeconds(30));
        }
        finally
        {
            foreach (var path in new[] { dbPath, dbPath + "-wal", dbPath + "-shm" })
            {
                try { File.Delete(path); } catch (IOException) { /* best effort */ }
            }
            GC.SuppressFinalize(this);
        }
    }

    /// <summary>
    /// Split an Aspire NATS connection string into a credential-free server URL and the
    /// <c>user:password</c> credential it carried, if any.
    /// </summary>
    internal static (string Url, string? Credential) SplitNatsConnectionString(string connectionString)
    {
        if (!Uri.TryCreate(connectionString, UriKind.Absolute, out var uri))
        {
            throw new InvalidOperationException(
                $"NATS connection string '{connectionString}' is not an absolute URI.");
        }

        var url = $"{uri.Scheme}://{uri.GetComponents(UriComponents.HostAndPort, UriFormat.UriEscaped)}";

        if (string.IsNullOrEmpty(uri.UserInfo))
        {
            return (url, null);
        }

        // NatsAuthHelper splits the stored credential on the first ':', matching the userinfo
        // layout. Unescape so a password containing reserved characters round-trips.
        var separatorIndex = uri.UserInfo.IndexOf(':');
        var credential = separatorIndex < 0
            ? Uri.UnescapeDataString(uri.UserInfo)
            : Uri.UnescapeDataString(uri.UserInfo[..separatorIndex])
              + ":"
              + Uri.UnescapeDataString(uri.UserInfo[(separatorIndex + 1)..]);

        return (url, credential);
    }

    private async Task WaitForFrontendReadyAsync(CancellationToken ct)
    {
        using var handler = new System.Net.Http.HttpClientHandler
        {
            ServerCertificateCustomValidationCallback = System.Net.Http.HttpClientHandler.DangerousAcceptAnyServerCertificateValidator,
        };
        using var client = new HttpClient(handler)
        {
            BaseAddress = new Uri(FrontendUrl),
            Timeout = TimeSpan.FromSeconds(5)
        };
        await WaitForFrontendReadyAsync(client, ct);
    }

    internal static async Task WaitForFrontendReadyAsync(HttpClient client, CancellationToken ct)
    {
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                using var response = await client.GetAsync(client.BaseAddress, ct);
                if (response.IsSuccessStatusCode)
                    return;
            }
            catch (Exception ex) when (!ct.IsCancellationRequested && ex is HttpRequestException or OperationCanceledException)
            {
                // Vite dev server not ready yet
            }

            await Task.Delay(500, ct);
        }
    }
}
