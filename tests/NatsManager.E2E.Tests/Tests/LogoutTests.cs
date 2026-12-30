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
        var environment = $"e2e-{Guid.NewGuid():N}"[..16];
        var username = $"reader{Guid.NewGuid():N}"[..16];
        var password = $"Aa1!{Guid.NewGuid():N}";
        var (client, handler) = await CreateAuthenticatedHttpClientAsync();
        using (client)
        using (handler)
        {
            var response = await client.PostAsJsonAsync("/api/access-control/users",
                new { username, displayName = username, password }, TestContext.Current.CancellationToken);
            response.EnsureSuccessStatusCode();
            await RegisterNatsEnvironmentAsync(client, environment);
            await CopyBackendCookiesToBrowserAsync(handler.CookieContainer);
        }

        // Limit the first account's real choices to one, even when other tests share the server.
        await Page.RouteAsync("**/api/environments?*pageSize=100*", route =>
            route.ContinueAsync(new() { Url = $"{route.Request.Url}&search={environment}" }), new() { Times = 1 });
        await NavigateAsync("/dashboard");
        var selector = Page.GetByPlaceholder("Select environment");
        await Expect(selector).ToHaveValueAsync(environment, new() { Timeout = 10_000 });
        // Keep the selector empty until the environment list has arrived.
        var pendingList = new TaskCompletionSource<IRoute>(TaskCreationOptions.RunContinuationsAsynchronously);
        await Page.RouteAsync("**/api/environments?*pageSize=100*", route => pendingList.SetResult(route), new() { Times = 1 });
        await Page.ReloadAsync(new() { WaitUntil = WaitUntilState.DOMContentLoaded });
        var list = await pendingList.Task.WaitAsync(TimeSpan.FromSeconds(10), TestContext.Current.CancellationToken);
        await Expect(selector).ToHaveValueAsync(string.Empty, new() { Timeout = 10_000 });
        await list.ContinueAsync();
        await Expect(selector).ToHaveValueAsync(environment, new() { Timeout = 10_000 });
        await Page.RouteAsync("**/api/search?*", route => route.FulfillAsync(new() { Status = 503 }));
        await Page.GetByRole(AriaRole.Button, new() { Name = "Search bookmarks" }).ClickAsync();
        var search = Page.GetByPlaceholder("Search bookmarks...");
        await search.FillAsync(environment);
        await Expect(Page.GetByRole(AriaRole.Option, new() { Name = environment }).First).ToBeVisibleAsync();
        await Page.GetByRole(AriaRole.Button, new() { Name = "Close dialog" }).ClickAsync();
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
        await Page.GetByRole(AriaRole.Button, new() { Name = "Search bookmarks" }).ClickAsync();
        await Page.RunAndWaitForResponseAsync(() => search.FillAsync(environment),
            r => r.Url.Contains("/api/search?") && r.Status == 503);
        await Expect(Page.GetByText("Search unavailable.")).ToBeVisibleAsync();
        await Expect(Page.GetByRole(AriaRole.Option)).ToHaveCountAsync(0);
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
