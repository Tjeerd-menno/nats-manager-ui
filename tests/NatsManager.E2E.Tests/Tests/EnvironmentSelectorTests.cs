using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

/// <summary>
/// E2E tests for the Environment Selector component in the sidebar.
/// </summary>
public sealed class EnvironmentSelectorTests(AppHostFixture fixture) : E2ETestBase(fixture)
{
    [Fact]
    public async Task EnvironmentSelector_ShowsSelectPlaceholder()
    {
        await LoginAsAdminAsync("/dashboard");

        var envSelector = Page.GetByPlaceholder("Select environment");
        await Expect(envSelector).ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task EnvironmentSelector_ShowsRegisteredEnvironments()
    {
        var envName = $"e2e-sel-{Guid.NewGuid():N}"[..16];

        // Register an environment via API
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient)
        using (handler)
        {
            await RegisterNatsEnvironmentAsync(httpClient, envName);

            await CopyBackendCookiesToBrowserAsync(handler.CookieContainer);
        }

        await NavigateAsync("/dashboard");

        // Click the environment selector
        var envSelector = Page.GetByPlaceholder("Select environment");
        await envSelector.ClickAsync();

        // The registered environment should appear in the dropdown
        await Expect(Page.GetByText(envName)).ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task EnvironmentSelector_SelectingEnvironment_EnablesNatsPages()
    {
        await LoginAndSetupEnvironmentAsync("/jetstream/streams");

        await Expect(Page.GetByRole(AriaRole.Button, new() { Name = "Create Stream" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task EnvironmentSelector_ReloadPreservesSelectionOnBackAndForward()
    {
        var dev = $"dev-{Guid.NewGuid():N}"[..16];
        var prod = $"prod-{Guid.NewGuid():N}"[..16];
        string devId, prodId;
        var (client, handler) = await CreateAuthenticatedHttpClientAsync();
        using (client)
        using (handler)
        {
            devId = await RegisterNatsEnvironmentAsync(client, dev);
            prodId = await RegisterNatsEnvironmentAsync(client, prod);
            await CopyBackendCookiesToBrowserAsync(handler.CookieContainer);
        }

        await NavigateAsync("/jetstream/streams");
        var selector = Page.GetByPlaceholder("Select environment");
        await selector.ClickAsync();
        await Page.GetByRole(AriaRole.Option, new() { Name = dev }).ClickAsync();
        await Expect(selector).ToHaveValueAsync(dev);

        await Expect(Page.GetByRole(AriaRole.Button, new() { Name = "Create Stream" })).ToBeVisibleAsync();

        // Hold the lazy Vite module so the environment changes while navigation is pending.
        var kvPage = new TaskCompletionSource<IRoute>(TaskCreationOptions.RunContinuationsAsynchronously);
        await Page.RouteAsync("**/kv/KvPage.tsx*", route => kvPage.SetResult(route), new() { Times = 1 });
        await Page.GetByText("Key-Value", new() { Exact = true }).ClickAsync();
        var pending = await kvPage.Task.WaitAsync(TimeSpan.FromSeconds(10), TestContext.Current.CancellationToken);
        await Expect(Page).ToHaveURLAsync($"{Fixture.FrontendUrl}/kv/buckets");
        await selector.ClickAsync();
        var buckets = await Page.RunAndWaitForResponseAsync(
            async () =>
            {
                await Page.GetByRole(AriaRole.Option, new() { Name = prod }).ClickAsync();
                await pending.ContinueAsync();
            },
            r => r.Url.EndsWith($"/api/environments/{prodId}/kv/buckets", StringComparison.Ordinal));
        Assert.True(buckets.Ok);
        await Expect(selector).ToHaveValueAsync(prod);

        await Page.ReloadAsync();
        await Expect(selector).ToHaveValueAsync(prod);
        var streams = await Page.RunAndWaitForRequestAsync(
            () => Page.GoBackAsync(),
            r => r.Url.Contains("/jetstream/streams?", StringComparison.Ordinal));
        Assert.Equal($"/api/environments/{devId}/jetstream/streams", new Uri(streams.Url).AbsolutePath);
        await Expect(selector).ToHaveValueAsync(dev);
        await Page.GoForwardAsync();
        await Expect(selector).ToHaveValueAsync(prod);
    }
}
