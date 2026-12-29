using System.Net.Http.Json;
using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

public sealed class LogoutTests(AppHostFixture fixture) : E2ETestBase(fixture)
{
    [Fact]
    public async Task LogoutButton_ClearsSessionAndRedirectsToLogin()
    {
        await LoginAsAdminAsync("/dashboard");

        // Verify we're on the dashboard
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Dashboard" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        var cookies = await Page.Context.CookiesAsync();
        Assert.DoesNotContain(cookies, cookie => cookie.Name == "XSRF-TOKEN");
        var antiforgery = Assert.Single(cookies, cookie => cookie.Name.StartsWith(".AspNetCore.Antiforgery.", StringComparison.Ordinal));
        Assert.True(antiforgery.HttpOnly);

        var logout = await Page.RunAndWaitForResponseAsync(
            () => Page.GetByLabel("Logout").ClickAsync(), "**/api/auth/logout");
        Assert.True(logout.Ok);
        Assert.False(string.IsNullOrEmpty(await logout.Request.HeaderValueAsync("X-XSRF-TOKEN")));

        // Should redirect to login page
        await Expect(Page.GetByRole(AriaRole.Button, new() { Name = "Sign in" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task SwitchingAccountsInSameTab_DropsPreviousSelectionAndLocalSearchResults()
    {
        var username = $"reader{Guid.NewGuid():N}"[..16];
        var password = $"Aa1!{Guid.NewGuid():N}";
        var (client, handler) = await CreateAuthenticatedHttpClientAsync();
        using (client)
        using (handler)
        {
            var response = await client.PostAsJsonAsync("/api/access-control/users",
                new { username, displayName = username, password }, TestContext.Current.CancellationToken);
            response.EnsureSuccessStatusCode();
        }

        await LoginAndSetupEnvironmentAsync();
        var selector = Page.GetByPlaceholder("Select environment");
        var environment = await selector.InputValueAsync();
        Assert.NotEmpty(environment);
        await Page.RouteAsync("**/api/search?*", route => route.FulfillAsync(new() { Status = 503 }));
        var search = Page.GetByPlaceholder("Search bookmarks...");
        await search.FillAsync(environment);
        await Expect(Page.GetByRole(AriaRole.Button, new() { Name = environment }).First).ToBeVisibleAsync();
        await Page.Keyboard.PressAsync("Escape");
        await Page.GetByLabel("Logout").ClickAsync();

        await Page.GetByLabel("Username").FillAsync(username);
        await Page.GetByLabel("Password").First.FillAsync(password);
        var environments = await Page.RunAndWaitForResponseAsync(
            () => Page.GetByRole(AriaRole.Button, new() { Name = "Sign in" }).ClickAsync(),
            r => r.Url.Contains("/api/environments?") && r.Url.Contains("pageSize=100"));
        Assert.True(environments.Ok);
        await Expect(selector).ToHaveValueAsync("");
        await selector.ClickAsync();
        await Expect(Page.GetByRole(AriaRole.Option)).ToHaveCountAsync(0);
        await Page.Keyboard.PressAsync("Escape");
        await Page.RunAndWaitForResponseAsync(() => search.FillAsync(environment),
            r => r.Url.Contains("/api/search?") && r.Status == 503);
        await Expect(Page.GetByText("No bookmarks match")).ToBeVisibleAsync();
        await Expect(Page.GetByText(environment, new() { Exact = true })).ToHaveCountAsync(0);
    }

    [Fact]
    public async Task AfterLogout_NavigatingToDashboard_RedirectsToLogin()
    {
        await LoginAsAdminAsync("/dashboard");

        await Page.GetByLabel("Logout").ClickAsync();
        await Expect(Page.GetByRole(AriaRole.Button, new() { Name = "Sign in" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Try navigating to a protected page
        await NavigateAsync("/dashboard");

        // Should still be on login
        await Expect(Page.GetByRole(AriaRole.Button, new() { Name = "Sign in" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }
}
