using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

public sealed class PreloadTests(AppHostFixture fixture) : E2ETestBase(fixture)
{
    private const string Layout = "**/shared/AppLayout.tsx*";

    private async Task ExpectDownloadAsync(Func<Task> trigger, string path)
    {
        var request = await Page.RunAndWaitForRequestAsync(trigger, path, new() { Timeout = 10_000 });
        var response = await request.ResponseAsync();
        Assert.NotNull(response);
        Assert.True(response.Ok);
    }

    [Theory]
    [InlineData("/login", "credentials")]
    [InlineData("/login", "oidc")]
    [InlineData("/login/", "credentials")]
    [InlineData("/LOGIN", "oidc")]
    [InlineData("/Login//?from=dashboard", "credentials")]
    public async Task Login_LoadsShellOnlyAfterSignInIntent(string path, string intent)
    {
        await Page.RouteAsync("**/api/auth/config", route => route.FulfillAsync(new()
        {
            Json = new { oidcEnabled = true }
        }));
        await NavigateAsync(path);
        var oidc = Page.GetByRole(AriaRole.Button, new() { Name = "Sign in with OpenID Connect" });
        await Expect(oidc).ToBeVisibleAsync(new() { Timeout = 10_000 });

        await ExpectDownloadAsync(
            () => intent == "oidc" ? oidc.FocusAsync() : Page.GetByLabel("Username").FillAsync("operator"),
            Layout);

        await Expect(oidc).ToBeVisibleAsync();
        await Expect(Page.GetByRole(AriaRole.Navigation)).ToHaveCountAsync(0);
    }

    [Fact]
    public async Task Dashboard_DownloadsShellWhileIdentityIsPendingWithoutShowingIt()
    {
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        await Page.RouteAsync("**/api/auth/me", async route =>
        {
            started.TrySetResult();
            await release.Task;
            await route.ContinueAsync();
        });

        try
        {
            var shell = await Page.RunAndWaitForResponseAsync(
                () => LoginAsAdminAsync("/dashboard"), Layout, new() { Timeout = 30_000 });
            Assert.True(shell.Ok);
            await started.Task.WaitAsync(TimeSpan.FromSeconds(10), TestContext.Current.CancellationToken);
            await Expect(Page.GetByRole(AriaRole.Navigation)).ToHaveCountAsync(0);
        }
        finally
        {
            release.TrySetResult();
        }

        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Dashboard" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Theory]
    [InlineData("hover")]
    [InlineData("focus")]
    [InlineData("touch")]
    public async Task Sidebar_DefersMonitoringUntilActivation(string intent)
    {
        await LoginAsAdminAsync("/dashboard");
        var dashboard = Page.GetByRole(AriaRole.Heading, new() { Name = "Dashboard" });
        await Expect(dashboard).ToBeVisibleAsync(new() { Timeout = 10_000 });
        await Page.GetByRole(AriaRole.Link, new() { Name = "Dashboard" }).HoverAsync();
        var link = Page.GetByRole(AriaRole.Link, new() { Name = "Monitoring", Exact = true });
        await Page.EvaluateAsync("document.__dashboardDocument = true");

        await (intent switch
        {
            "hover" => link.HoverAsync(),
            "focus" => link.FocusAsync(),
            "touch" => link.DispatchEventAsync("touchstart"),
            _ => throw new ArgumentOutOfRangeException(nameof(intent))
        });

        await Expect(dashboard).ToBeVisibleAsync();
        // A speculative import would already have consumed the only module request.
        await ExpectDownloadAsync(() => intent switch
        {
            "hover" => Page.Mouse.DownAsync(),
            "focus" => link.PressAsync("Enter"),
            _ => link.DispatchEventAsync("click")
        }, "**/monitoring/MonitoringPage.tsx*");
        if (intent == "hover")
        {
            await Expect(dashboard).ToBeVisibleAsync();
            await Page.Mouse.UpAsync();
        }
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Monitoring" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
        Assert.True(await Page.EvaluateAsync<bool>("document.__dashboardDocument === true"),
            "Monitoring should reuse the Dashboard document after a successful preload.");
    }
}
