using System.Net;
using System.Net.Http.Json;
using NatsManager.Web.Tests.Middleware;
using Shouldly;

namespace NatsManager.Web.Tests.Endpoints;

public sealed class AuthEndpointTests : IClassFixture<NatsManagerWebAppFactory>
{
    private readonly HttpClient _client;
    private readonly NatsManagerWebAppFactory _factory;

    public AuthEndpointTests(NatsManagerWebAppFactory factory)
    {
        _factory = factory;
        _client = factory.CreateAnonymousClient();
    }

    [Fact]
    public async Task Login_ShouldEstablishPrivateCookieBeforeTabsRequestTheirTokens()
    {
        using var app = _factory.WithSecurityOptions(antiforgery: true);
        using var client = app.CreateClient();
        var ct = TestContext.Current.CancellationToken;
        var credentials = new
        {
            Username = NatsManagerWebAppFactory.BootstrapAdminUsername,
            Password = NatsManagerWebAppFactory.BootstrapAdminPassword
        };

        client.DefaultRequestHeaders.Add(TestAuthHandler.AuthModeHeaderName, "anonymous");
        using var login = await client.PostAsJsonAsync("/api/auth/login", credentials, ct);
        login.StatusCode.ShouldBe(HttpStatusCode.OK);
        login.Headers.Contains("X-XSRF-TOKEN").ShouldBeFalse();
        var cookies = login.Headers.GetValues("Set-Cookie");
        cookies.ShouldContain(c => c.StartsWith(".AspNetCore.Antiforgery.", StringComparison.Ordinal)
            && c.Contains("httponly", StringComparison.OrdinalIgnoreCase));

        client.DefaultRequestHeaders.Remove(TestAuthHandler.AuthModeHeaderName);
        using var me = await client.GetAsync("/api/auth/me", ct);
        me.Headers.GetValues("X-XSRF-TOKEN").Single().ShouldNotBeNullOrWhiteSpace();
        if (me.Headers.TryGetValues("Set-Cookie", out var updatedCookies))
        {
            updatedCookies.ShouldNotContain(c => c.StartsWith(".AspNetCore.Antiforgery.", StringComparison.Ordinal));
        }
    }

    [Fact]
    public async Task Login_WithInvalidCredentials_ShouldReturn401()
    {
        var payload = new { Username = "unknown", Password = "wrong" };

        var response = await _client.PostAsJsonAsync("/api/auth/login", payload, TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task GetCurrentUser_WhenNotAuthenticated_ShouldReturn200WithNullBody()
    {
        var ct = TestContext.Current.CancellationToken;
        var response = await _client.GetAsync("/api/auth/me", ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var body = await response.Content.ReadAsStringAsync(ct);
        body.ShouldBe("null");
    }

    [Theory]
    [InlineData("Operator", true)]
    [InlineData("Administrator", true)]
    [InlineData("ReadOnly", false)]
    public async Task GetCurrentUser_ShouldScopeOperatorAccess(string role, bool canOperate)
    {
        var id = Guid.NewGuid();
        using var client = _factory.CreateAuthenticatedClientWithScopedRole(role, id);
        var me = await client.GetFromJsonAsync<System.Text.Json.JsonElement>(
            "/api/auth/me", TestContext.Current.CancellationToken);
        var ids = me.GetProperty("operatorEnvironmentIds").EnumerateArray().Select(value => value.GetGuid()).ToArray();

        ids.ShouldBe(canOperate ? new[] { id } : Array.Empty<Guid>());
    }

    [Fact]
    public async Task GetAuthConfig_WhenOidcIsNotConfigured_ShouldReturnDisabledOidc()
    {
        var config = await _client.GetFromJsonAsync<AuthConfigResponse>(
            "/api/auth/config",
            TestContext.Current.CancellationToken);

        config.ShouldNotBeNull();
        config.OidcEnabled.ShouldBeFalse();
        config.OidcLoginPath.ShouldBe("/api/auth/oidc/login");
    }

    [Fact]
    public async Task Logout_ShouldReturn200()
    {
        using var authenticatedClient = _factory.CreateAuthenticatedClient();
        var response = await authenticatedClient.PostAsync("/api/auth/logout", null, TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task OidcLogin_WhenOidcIsNotConfigured_ShouldReturn404()
    {
        var response = await _client.GetAsync(
            "/api/auth/oidc/login?returnUrl=%2Fdashboard",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Theory]
    [InlineData("/dashboard", "/dashboard")]
    [InlineData("http://evil.example/path", "/")]
    [InlineData("https://evil.example/path", "/")]
    [InlineData("//evil.com", "/")]
    [InlineData("\\\\evil.com", "/")]
    [InlineData("/\\\\evil.com", "/")]
    public async Task OidcLogout_WhenReturnUrlIsProvided_ShouldUseSafeRedirect(string returnUrl, string expectedLocation)
    {
        using var authenticatedClient = CreateAuthenticatedClientWithoutRedirect();

        var response = await authenticatedClient.PostAsync(
            $"/api/auth/oidc/logout?returnUrl={Uri.EscapeDataString(returnUrl)}", null,
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Redirect);
        response.Headers.Location.ShouldNotBeNull();
        response.Headers.Location.OriginalString.ShouldBe(expectedLocation);
    }

    private HttpClient CreateAuthenticatedClientWithoutRedirect()
    {
        var client = _factory.CreateClient(new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions
        {
            AllowAutoRedirect = false
        });
        client.DefaultRequestHeaders.Add(TestAuthHandler.AuthModeHeaderName, "authenticated");
        client.DefaultRequestHeaders.Add(TestAuthHandler.UserIdHeaderName, TestAuthHandler.DefaultUserId.ToString());
        client.DefaultRequestHeaders.Add(TestAuthHandler.UsernameHeaderName, NatsManagerWebAppFactory.BootstrapAdminUsername);
        client.DefaultRequestHeaders.Add(TestAuthHandler.DisplayNameHeaderName, "Administrator");
        client.DefaultRequestHeaders.Add(TestAuthHandler.RolesHeaderName, "Administrator");
        return client;
    }

    private sealed record AuthConfigResponse(bool OidcEnabled, string OidcLoginPath);
}
