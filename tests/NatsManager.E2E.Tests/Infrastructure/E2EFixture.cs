using Aspire.Hosting;
using Aspire.Hosting.Testing;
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
public sealed class AppHostFixture : IAsyncLifetime
{
    private static readonly TimeSpan ResourceTimeout = TimeSpan.FromMinutes(5);
    private const string UsernameParameter = "Parameters__bootstrap-admin-username";
    private const string PasswordParameter = "Parameters__bootstrap-admin-password";
    private const string NatsUsernameParameter = "Parameters__nats-username";
    private const string NatsPasswordParameter = "Parameters__nats-password";
    private const string EncryptionKeyParameter = "Parameters__backend-encryption-key";
    private const string OpenIdentityStackEnabled = "OPENIDENTITYSTACK_ENABLED";
    private const string NatsUsername = "nats";
    private const string NatsPassword = "Nats123!";
    public const string BootstrapAdminUsername = "admin";
    public const string BootstrapAdminPassword = "Admin123!";
    public const string EncryptionKey = "JFar2auhLPoLfMvwy62dhRltrwY3EEPmFJ1svc17pn0=";

    private DistributedApplication app = default!;
    private ResourceNotificationService resourceNotificationService = default!;
    private string? _dbPath;
    private string? _originalUsernameParameter;
    private string? _originalPasswordParameter;
    private string? _originalNatsUsernameParameter;
    private string? _originalNatsPasswordParameter;
    private string? _originalEncryptionKeyParameter;
    private string? _originalOpenIdentityStackEnabled;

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

    public async ValueTask InitializeAsync()
    {
        // Use an ephemeral SQLite database so each test run starts clean
        _dbPath = Path.Combine(Path.GetTempPath(), $"natsmanager-e2e-{Guid.NewGuid():N}.db");

        _originalUsernameParameter = Environment.GetEnvironmentVariable(UsernameParameter);
        _originalPasswordParameter = Environment.GetEnvironmentVariable(PasswordParameter);
        _originalNatsUsernameParameter = Environment.GetEnvironmentVariable(NatsUsernameParameter);
        _originalNatsPasswordParameter = Environment.GetEnvironmentVariable(NatsPasswordParameter);
        _originalEncryptionKeyParameter = Environment.GetEnvironmentVariable(EncryptionKeyParameter);
        _originalOpenIdentityStackEnabled = Environment.GetEnvironmentVariable(OpenIdentityStackEnabled);

        Environment.SetEnvironmentVariable(UsernameParameter, BootstrapAdminUsername);
        Environment.SetEnvironmentVariable(PasswordParameter, BootstrapAdminPassword);
        // The AppHost declares nats-username/nats-password as parameters with no default,
        // so the NATS resource cannot start unless they are supplied here. Without these the
        // whole application graph fails at startup (nats -> backend -> frontend).
        Environment.SetEnvironmentVariable(NatsUsernameParameter, NatsUsername);
        Environment.SetEnvironmentVariable(NatsPasswordParameter, NatsPassword);
        Environment.SetEnvironmentVariable(EncryptionKeyParameter, EncryptionKey);
        Environment.SetEnvironmentVariable(OpenIdentityStackEnabled, "false");

        var appHost = await DistributedApplicationTestingBuilder
            .CreateAsync<Projects.NatsManager_AppHost>(
                args: [],
                configureBuilder: (appOptions, _) => appOptions!.DisableDashboard = true);

        // Isolate each run from streams left in the persistent AppHost container.
        var nats = appHost.Resources.OfType<ContainerResource>().Single(r => r.Name == "nats");
        appHost.CreateResourceBuilder(nats).WithLifetime(ContainerLifetime.Session);

        FrontendDirectory = Path.Combine(appHost.AppHostDirectory, "..", "NatsManager.Frontend");
        Directory.CreateDirectory(ProductionWebRoot);

        // Inject ephemeral SQLite path into the backend project resource
        var backendResource = appHost.Resources.Single(r => r.Name == "backend");
        backendResource.Annotations.Add(new EnvironmentCallbackAnnotation(context =>
        {
            context.EnvironmentVariables["ConnectionStrings__DefaultConnection"] = $"Data Source={_dbPath}";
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

        this.app = await appHost.BuildAsync();
        this.resourceNotificationService = this.app.Services.GetRequiredService<ResourceNotificationService>();
        await this.app.StartAsync();

        using var cts = new CancellationTokenSource(ResourceTimeout);

        // Wait for backend to be healthy
        await this.resourceNotificationService
            .WaitForResourceHealthyAsync("backend", cts.Token);

        // Wait for frontend to reach Running state (npm apps don't have health checks)
        await this.resourceNotificationService
            .WaitForResourceAsync("frontend", KnownResourceStates.Running, cts.Token);

        // Resolve endpoint URLs
        using var backendClient = this.app.CreateHttpClient("backend");
        BackendUrl = backendClient.BaseAddress?.ToString().TrimEnd('/')
            ?? throw new InvalidOperationException("Backend URL not found.");

        using var frontendClient = this.app.CreateHttpClient("frontend");
        FrontendUrl = frontendClient.BaseAddress?.ToString().TrimEnd('/')
            ?? throw new InvalidOperationException("Frontend URL not found.");

        // Resolve NATS connection URL for test environment registration. Aspire hands back
        // `nats://<user>:<password>@host:port`, but the backend refuses to store a server URL
        // with embedded credentials, so split it into the URL and a UserPassword credential.
        var natsConnectionString = await this.app.GetConnectionStringAsync("nats")
            ?? throw new InvalidOperationException("NATS connection string not found.");
        (NatsUrl, NatsCredential) = SplitNatsConnectionString(natsConnectionString);

        // Poll until the Vite dev server is actually serving content
        await WaitForFrontendReadyAsync(cts.Token);
    }

    public async ValueTask DisposeAsync()
    {
        if (this.app is not null)
        {
            await this.app.DisposeAsync();
        }

        // Clean up the ephemeral SQLite database
        if (_dbPath is not null && File.Exists(_dbPath))
        {
            try { File.Delete(_dbPath); } catch { /* best effort */ }
            try { File.Delete(_dbPath + "-wal"); } catch { /* best effort */ }
            try { File.Delete(_dbPath + "-shm"); } catch { /* best effort */ }
        }

        Environment.SetEnvironmentVariable(UsernameParameter, _originalUsernameParameter);
        Environment.SetEnvironmentVariable(PasswordParameter, _originalPasswordParameter);
        Environment.SetEnvironmentVariable(NatsUsernameParameter, _originalNatsUsernameParameter);
        Environment.SetEnvironmentVariable(NatsPasswordParameter, _originalNatsPasswordParameter);
        Environment.SetEnvironmentVariable(EncryptionKeyParameter, _originalEncryptionKeyParameter);
        Environment.SetEnvironmentVariable(OpenIdentityStackEnabled, _originalOpenIdentityStackEnabled);

        GC.SuppressFinalize(this);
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
        using var httpClient = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(5) };
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var response = await httpClient.GetAsync(FrontendUrl, ct);
                if (response.IsSuccessStatusCode)
                    return;
            }
            catch (Exception) when (!ct.IsCancellationRequested)
            {
                // Vite dev server not ready yet
            }

            await Task.Delay(500, ct);
        }
    }
}
