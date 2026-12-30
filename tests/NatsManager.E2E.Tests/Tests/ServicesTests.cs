using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

/// <summary>
/// E2E tests for the Services discovery page using a real NATS instance.
/// </summary>
public sealed class ServicesTests(AppHostFixture fixture) : E2ETestBase(fixture)
{
    [Fact]
    public async Task ServicesPage_ShowsNoEnvironmentMessage_WhenNoEnvironmentSelected()
    {
        await LoginWithoutSelectedEnvironmentAsync("/services");

        await Expect(Page.GetByText("Select an environment to view services"))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task TestRequest_ShowsTheLiveDestinationBeforeSending()
    {
        await Page.RouteAsync("**/api/environments/*/services", route => route.FulfillAsync(new()
        {
            ContentType = "application/json",
            Body = """
                [{"name":"orders","id":"east","version":"1","description":"Orders","stats":null,
                  "endpoints":[{"name":"ping","subject":"orders.ping","queueGroup":null}]}]
                """,
        }));
        await LoginAndSetupEnvironmentAsync("/services");
        await Page.GetByRole(AriaRole.Button, new() { Name = "Open orders instance east" }).ClickAsync();
        await Page.GetByRole(AriaRole.Button, new() { Name = "Live service request" }).ClickAsync();

        var dialog = Page.GetByRole(AriaRole.Dialog, new() { Name = "Live service request" });
        var send = dialog.GetByRole(AriaRole.Button, new() { Name = "Send live request", Exact = true });
        await Expect(send).ToBeDisabledAsync();
        await dialog.GetByRole(AriaRole.Button, new() { Name = "orders.ping" }).ClickAsync();
        var environment = await Page.GetByPlaceholder("Select environment").InputValueAsync();
        Assert.False(string.IsNullOrWhiteSpace(environment));
        await Expect(dialog).ToContainTextAsync($"orders.ping in {environment}");
        await Expect(send).ToBeEnabledAsync();
    }

    [Fact]
    public async Task ServicesPage_ShowsEmptyState_WhenNoServicesRegistered()
    {
        await LoginAndSetupEnvironmentAsync("/services");

        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Services" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // With a fresh NATS instance, no services should be discovered
        await Expect(Page.GetByText("No services discovered"))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }
}
