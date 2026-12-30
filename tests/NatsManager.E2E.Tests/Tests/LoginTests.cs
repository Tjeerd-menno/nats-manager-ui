using Shouldly;
using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

/// <summary>
/// E2E tests for the login flow.
/// </summary>
public sealed class LoginTests(AppHostFixture fixture) : E2ETestBase(fixture)
{
    [Fact]
    public async Task LoginPage_RendersLoginForm()
    {
        await NavigateAsync("/login");

        var title = Page.GetByText("NATS Manager");
        await Expect(title).ToBeVisibleAsync();

        var usernameInput = Page.GetByLabel("Username");
        await Expect(usernameInput).ToBeVisibleAsync();

        var signInButton = Page.GetByRole(AriaRole.Button, new() { Name = "Sign in" });
        await Expect(signInButton).ToBeVisibleAsync();
    }

    [Fact]
    public async Task LoginPage_WithValidCredentials_RedirectsToDashboard()
    {
        await NavigateAsync("/login");

        await Page.GetByLabel("Username").FillAsync(AppHostFixture.BootstrapAdminUsername);
        await Page.GetByLabel("Password").First.FillAsync(AppHostFixture.BootstrapAdminPassword);
        await Page.GetByRole(AriaRole.Button, new() { Name = "Sign in" }).ClickAsync();

        // Should redirect to dashboard after successful login
        await Page.WaitForURLAsync("**/dashboard", new PageWaitForURLOptions { Timeout = 15_000 });
        Page.Url.ShouldContain("/dashboard");
    }

    [Fact]
    public async Task Login_WithTwoFreshTabs_FirstTabCanLogOutAfterBothBootstraps()
    {
        var other = await Page.Context.NewPageAsync();
        await other.RunAndWaitForResponseAsync(
            () => other.GotoAsync($"{Fixture.FrontendUrl}/login"), "**/api/auth/config");
        await NavigateAsync("/login");

        // Both bootstraps start with the login cookies. Deliver the other tab's response last.
        var otherStarted = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var firstLoaded = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        await Page.RouteAsync("**/api/auth/me", async route =>
        {
            await otherStarted.Task;
            await route.ContinueAsync();
        });
        await other.RouteAsync("**/api/auth/me", async route =>
        {
            var headers = await route.Request.AllHeadersAsync();
            otherStarted.TrySetResult();
            await firstLoaded.Task;
            var response = await route.FetchAsync(new() { Headers = headers });
            await route.FulfillAsync(new() { Response = response });
        });

        try
        {
            await Page.GetByLabel("Username").FillAsync(AppHostFixture.BootstrapAdminUsername);
            await Page.GetByLabel("Password").First.FillAsync(AppHostFixture.BootstrapAdminPassword);
            await Page.GetByRole(AriaRole.Button, new() { Name = "Sign in" }).ClickAsync();
            await Expect(Page.GetByLabel("Logout")).ToBeVisibleAsync(new() { Timeout = 15_000 });
        }
        finally
        {
            otherStarted.TrySetResult();
            firstLoaded.TrySetResult();
        }

        await Expect(other.GetByLabel("Logout")).ToBeVisibleAsync(new() { Timeout = 15_000 });
        var logout = await Page.RunAndWaitForResponseAsync(
            () => Page.GetByLabel("Logout").ClickAsync(), "**/api/auth/logout");
        logout.Status.ShouldBe(200);
        await Expect(other.GetByLabel("Username")).ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task LoginPage_WithInvalidCredentials_ShowsError()
    {
        await NavigateAsync("/login");

        await Page.GetByLabel("Username").FillAsync(AppHostFixture.BootstrapAdminUsername);
        await Page.GetByLabel("Password").First.FillAsync("wrongpassword");
        await Page.GetByRole(AriaRole.Button, new() { Name = "Sign in" }).ClickAsync();

        // Should show the API-provided error message
        var errorAlert = Page.GetByRole(AriaRole.Alert).GetByText("Invalid credentials.", new() { Exact = true });
        await Expect(errorAlert).ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Should stay on login page
        Page.Url.ShouldContain("/login");
    }

    [Fact]
    public async Task UnauthenticatedUser_IsRedirectedToLogin()
    {
        await NavigateAsync("/dashboard");

        // Should redirect unauthenticated users to the login page
        await Page.WaitForURLAsync("**/login?returnUrl=%2Fdashboard", new PageWaitForURLOptions { Timeout = 10_000 });
        Page.Url.ShouldEndWith("/login?returnUrl=%2Fdashboard");
    }
}
