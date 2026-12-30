using Microsoft.Playwright;
using System.Net;
using System.Net.Http.Headers;
using System.Text;

namespace NatsManager.E2E.Tests.Infrastructure;

/// <summary>
/// Base class for E2E tests. All tests share the Chromium process owned by
/// <see cref="BrowserFixture"/>; each test gets its own isolated browser context + page.
/// </summary>
public abstract class E2ETestBase : IAsyncLifetime
{
    /// <summary>Pause between login attempts while the Aspire backend finishes warming up.</summary>
    private static readonly TimeSpan ColdStartRetryDelay = TimeSpan.FromSeconds(1);

    private IBrowserContext? context;

    protected AppHostFixture Fixture { get; }
    protected IPage Page { get; private set; } = default!;

    protected E2ETestBase(AppHostFixture fixture)
    {
        Fixture = fixture;
    }

    public async ValueTask InitializeAsync()
    {
        await Fixture.EnsureStartedAsync();
        var browser = await BrowserFixture.GetBrowserAsync();
        context = await browser.NewContextAsync(new BrowserNewContextOptions
        {
            IgnoreHTTPSErrors = true,
        });
        Page = await context.NewPageAsync();

        Page.Console += (_, msg) =>
        {
            string msgType = msg.Type.ToUpperInvariant();
            if (msgType is "ERROR" or "WARNING")
            {
                Console.WriteLine($"[BROWSER {msgType}] {msg.Text}");
            }
        };

        Page.PageError += (_, error) =>
        {
            Console.WriteLine($"[BROWSER PAGE ERROR] {error}");
        };
    }

    public async ValueTask DisposeAsync()
    {
        if (Page is not null) await Page.CloseAsync();
        if (context is not null) await context.CloseAsync();
        GC.SuppressFinalize(this);
    }

    /// <summary>
    /// Navigate to a path relative to the frontend URL.
    /// </summary>
    protected async Task NavigateAsync(string path = "/")
    {
        await Page.GotoAsync($"{Fixture.FrontendUrl}{path}", new PageGotoOptions
        {
            WaitUntil = WaitUntilState.DOMContentLoaded,
        });
    }

    /// <summary>
    /// Log in as the default admin user and navigate to the specified path.
    /// </summary>
    protected async Task LoginAsAdminAsync(string navigateTo = "/dashboard")
    {
        // Login directly via the backend API (bypassing Vite proxy) for reliable session creation
        using var handler = new HttpClientHandler
        {
            CookieContainer = new System.Net.CookieContainer(),
            ServerCertificateCustomValidationCallback = HttpClientHandler.DangerousAcceptAnyServerCertificateValidator,
        };
        using var httpClient = new HttpClient(handler) { BaseAddress = new Uri(Fixture.BackendUrl) };

        await LoginAsync(httpClient);

        await CopyBackendCookiesToBrowserAsync(handler.CookieContainer);

        await NavigateAsync(navigateTo);
    }

    /// <summary>
    /// Create an authenticated HttpClient with the admin session cookie.
    /// </summary>
    protected async Task<(HttpClient Client, HttpClientHandler Handler)> CreateAuthenticatedHttpClientAsync()
    {
        var handler = new HttpClientHandler
        {
            CookieContainer = new System.Net.CookieContainer(),
            ServerCertificateCustomValidationCallback = HttpClientHandler.DangerousAcceptAnyServerCertificateValidator,
        };
        var httpClient = new HttpClient(handler) { BaseAddress = new Uri(Fixture.BackendUrl) };

        await LoginAsync(httpClient);

        return (httpClient, handler);
    }

    /// <summary>
    /// Register a NATS environment pointing to the Aspire NATS container via the backend API.
    /// Returns the environment ID.
    /// </summary>
    protected async Task<string> RegisterNatsEnvironmentAsync(HttpClient httpClient, string envName)
    {
        var ct = TestContext.Current.CancellationToken;
        // The Aspire NATS container requires authentication, so register the credential
        // alongside the URL. Without it every request that opens a connection - and the
        // health check behind the Available status - fails to authenticate.
        var credential = Fixture.NatsCredential;
        var payload = new
        {
            name = envName,
            serverUrl = Fixture.NatsUrl,
            credentialType = credential is null ? "None" : "UserPassword",
            credential,
        };

        var response = await httpClient.PostAsync("/api/environments",
            new StringContent(System.Text.Json.JsonSerializer.Serialize(payload),
                System.Text.Encoding.UTF8, "application/json"),
            ct);
        response.EnsureSuccessStatusCode();

        var content = await response.Content.ReadAsStringAsync(ct);
        // Extract ID from JSON response
        var doc = System.Text.Json.JsonDocument.Parse(content);
        return doc.RootElement.GetProperty("id").GetString()!;
    }

    protected async Task LoginWithoutSelectedEnvironmentAsync(string navigateTo)
    {
        // A single environment is selected automatically. Do not depend on other tests to create choices.
        var (client, handler) = await CreateAuthenticatedHttpClientAsync();
        using (client)
        using (handler)
        {
            var suffix = Guid.NewGuid().ToString("N")[..12];
            await RegisterNatsEnvironmentAsync(client, $"dev-{suffix}");
            await RegisterNatsEnvironmentAsync(client, $"prod-{suffix}");
            await CopyBackendCookiesToBrowserAsync(handler.CookieContainer);
        }

        await NavigateAsync(navigateTo);
        var selector = Page.GetByPlaceholder("Select environment");
        await selector.ClickAsync();
        await Expect(Page.GetByRole(AriaRole.Option).Nth(1)).ToBeVisibleAsync();
        await selector.PressAsync("Escape");
        await Expect(selector).ToHaveValueAsync(string.Empty);
    }

    /// <summary>
    /// Login as admin and register a NATS environment pointing to the Aspire container.
    /// Injects session cookie into the browser context and navigates to the target page.
    /// Returns the environment ID.
    /// </summary>
    protected async Task<string> LoginAndSetupEnvironmentAsync(string navigateTo = "/dashboard")
    {
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient)
        using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            await CopyBackendCookiesToBrowserAsync(handler.CookieContainer);

            await NavigateAsync(navigateTo);

            // Select the environment in the sidebar
            var envSelector = Page.GetByPlaceholder("Select environment");
            await envSelector.ClickAsync();
            await Page.GetByText(envName).ClickAsync();

            return envId;
        }
    }

    protected static ILocatorAssertions Expect(ILocator locator) =>
        Assertions.Expect(locator);

    protected static IPageAssertions Expect(IPage page) =>
        Assertions.Expect(page);

    protected async Task FilterEnvironmentsAsync(string searchTerm)
    {
        var searchInput = Page.GetByPlaceholder("Search environments...");
        await Expect(searchInput).ToBeVisibleAsync(new() { Timeout = 10_000 });
        await searchInput.FillAsync(searchTerm);
    }

    /// <summary>
    /// Authenticate <paramref name="httpClient"/> as the bootstrap admin and prime it with an
    /// antiforgery header. Login is retried a few times to absorb cold-start failures while the
    /// Aspire backend finishes warming up; a non-transient failure still throws.
    /// </summary>
    private static async Task LoginAsync(HttpClient httpClient)
    {
        const int maxAttempts = 3;
        var credentials = $$"""{"username":"{{AppHostFixture.BootstrapAdminUsername}}","password":"{{AppHostFixture.BootstrapAdminPassword}}"}""";

        HttpResponseMessage? loginResponse = null;
        for (var attempt = 1; attempt <= maxAttempts; attempt++)
        {
            loginResponse = await httpClient.PostAsync(
                "/api/auth/login",
                new StringContent(credentials, Encoding.UTF8, "application/json"),
                TestContext.Current.CancellationToken);

            if (loginResponse.IsSuccessStatusCode)
            {
                break;
            }

            if (attempt < maxAttempts)
            {
                await Task.Delay(ColdStartRetryDelay, TestContext.Current.CancellationToken);
            }
        }

        loginResponse!.EnsureSuccessStatusCode();

        await InitializeAntiforgeryAsync(httpClient);
    }

    private static async Task InitializeAntiforgeryAsync(HttpClient httpClient)
    {
        using var meResponse = await httpClient.GetAsync("/api/auth/me", TestContext.Current.CancellationToken);
        meResponse.EnsureSuccessStatusCode();

        var token = meResponse.Headers.GetValues("X-XSRF-TOKEN").Single();
        if (string.IsNullOrWhiteSpace(token))
        {
            throw new InvalidOperationException("GET /api/auth/me returned an empty antiforgery token.");
        }

        httpClient.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        httpClient.DefaultRequestHeaders.Add("X-XSRF-TOKEN", token);

        httpClient.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
    }

    protected async Task CopyBackendCookiesToBrowserAsync(CookieContainer cookieContainer)
    {
        var frontendUri = new Uri(Fixture.FrontendUrl);
        var isFrontendSecure = string.Equals(frontendUri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase);

        // Use GetAllCookies() so we don't miss cookies whose stored URL doesn't
        // exactly match Fixture.BackendUrl (e.g. due to Aspire service-discovery URLs).
        var cookies = cookieContainer.GetAllCookies()
            .Select(cookie => new Microsoft.Playwright.Cookie
            {
                Name = cookie.Name,
                Value = cookie.Value,
                Url = Fixture.FrontendUrl,
                HttpOnly = cookie.HttpOnly,
                Secure = isFrontendSecure,
                SameSite = SameSiteAttribute.Strict,
            })
            .ToArray();

        if (cookies.Length > 0)
        {
            await Page.Context.AddCookiesAsync(cookies);
        }
    }
}
