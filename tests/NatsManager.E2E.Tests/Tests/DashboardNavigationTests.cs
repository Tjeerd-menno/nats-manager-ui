using Shouldly;
using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

/// <summary>
/// E2E tests for dashboard navigation and sidebar routing.
/// </summary>
public sealed class DashboardNavigationTests(AppHostFixture fixture) : E2ETestBase(fixture)
{
    [Fact]
    public async Task Dashboard_LoadsAfterLogin()
    {
        await LoginAsAdminAsync("/dashboard");

        // Dashboard page should be visible
        var heading = Page.GetByRole(AriaRole.Heading, new() { Name = "Dashboard" });
        await Expect(heading).ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task Dashboard_TryAgainRecoversAfterLayoutDownloadFails()
    {
        const string layout = "**/shared/AppLayout.tsx*";
        await Page.RouteAsync(layout, route => route.FulfillAsync(new() { Status = 503 }));
        await LoginAsAdminAsync("/dashboard");

        var retry = Page.GetByRole(AriaRole.Button, new() { Name = "Try again" });
        await Expect(retry).ToBeVisibleAsync(new() { Timeout = 10_000 });
        await Page.UnrouteAsync(layout);
        await retry.ClickAsync();

        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Dashboard" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task Sidebar_MonitoringOpensAfterFailedMousePressPreload()
    {
        await LoginAsAdminAsync("/dashboard");
        var monitoring = Page.GetByRole(AriaRole.Link, new() { Name = "Monitoring", Exact = true });

        // An evaluation failure reproduces browsers that cache a failed import for the document.
        const string module = "**/monitoring/MonitoringPage.tsx*";
        await Page.RouteAsync(module, route => route.FulfillAsync(new()
        {
            ContentType = "text/javascript",
            Body = "throw new Error('Monitoring unavailable');"
        }), new() { Times = 1 });
        await monitoring.HoverAsync();
        var preload = await Page.RunAndWaitForResponseAsync(() => Page.Mouse.DownAsync(), module);
        await preload.FinishedAsync();
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Dashboard" })).ToBeVisibleAsync();

        await Page.Mouse.UpAsync();

        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Monitoring" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task Sidebar_DisplaysAllNavigationItems()
    {
        await LoginAsAdminAsync("/dashboard");

        var sidebar = Page.GetByRole(AriaRole.Navigation);
        string[] labels = ["Dashboard", "Environments", "Monitoring", "JetStream", "Key-Value", "Object Store", "Services", "Core NATS", "Audit Log", "Users"];
        foreach (var label in labels)
        {
            await Expect(sidebar.GetByText(label, new() { Exact = true })).ToBeVisibleAsync();
        }
    }

    [Fact]
    public async Task Sidebar_CanNavigateToJetStream()
    {
        await LoginAsAdminAsync("/dashboard");

        await Page.GetByText("JetStream", new PageGetByTextOptions { Exact = true }).ClickAsync();
        await Page.WaitForURLAsync("**/jetstream/streams", new PageWaitForURLOptions { Timeout = 10_000 });
        Page.Url.ShouldContain("/jetstream/streams");
    }

    [Fact]
    public async Task Sidebar_CanNavigateToKeyValue()
    {
        await LoginAsAdminAsync("/dashboard");

        await Page.GetByText("Key-Value", new PageGetByTextOptions { Exact = true }).ClickAsync();
        await Page.WaitForURLAsync("**/kv/buckets", new PageWaitForURLOptions { Timeout = 10_000 });
        Page.Url.ShouldContain("/kv/buckets");
    }

    [Fact]
    public async Task Sidebar_CanNavigateToAuditLog()
    {
        await LoginAsAdminAsync("/dashboard");

        await Page.GetByText("Audit Log", new PageGetByTextOptions { Exact = true }).ClickAsync();
        await Page.WaitForURLAsync("**/audit", new PageWaitForURLOptions { Timeout = 10_000 });
        Page.Url.ShouldContain("/audit");
    }

    [Fact]
    public async Task Header_ShowsUserDisplayName()
    {
        await LoginAsAdminAsync("/dashboard");

        // The header should show the admin user's display name
        var userDisplay = Page.GetByText("Administrator");
        await Expect(userDisplay).ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task Header_ShowsNatsManagerBranding()
    {
        await LoginAsAdminAsync("/dashboard");

        var branding = Page.GetByText("NATS Manager").First;
        await Expect(branding).ToBeVisibleAsync();
    }
}
