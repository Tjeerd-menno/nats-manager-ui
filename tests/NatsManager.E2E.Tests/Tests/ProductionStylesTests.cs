using System.Diagnostics;
using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

public sealed class ProductionStylesTests(AppHostFixture fixture) : E2ETestBase(fixture)
{
    [Fact]
    public async Task ProductionStyles_WithoutServerTiming_AllowBundledStylesAndModalScrollLock()
    {
        // Other tests need Vite's development server. Serve this bundle directly from the API host.
        using var build = Process.Start(new ProcessStartInfo("node")
        {
            WorkingDirectory = Fixture.FrontendDirectory,
            ArgumentList = { "node_modules/vite/bin/vite.js", "build", "--outDir", Fixture.ProductionWebRoot }
        })!;
        await build.WaitForExitAsync(TestContext.Current.CancellationToken);
        Assert.Equal(0, build.ExitCode);

        var (client, handler) = await CreateAuthenticatedHttpClientAsync();
        using (client)
        using (handler)
        {
            await CopyBackendCookiesToBrowserAsync(handler.CookieContainer);
        }

        var url = $"{Fixture.BackendUrl}/environments";
        await Page.RouteAsync(url, async route =>
        {
            var response = await route.FetchAsync();
            var headers = new Dictionary<string, string>(response.Headers, StringComparer.OrdinalIgnoreCase);
            headers.Remove("Server-Timing");
            await route.FulfillAsync(new() { Response = response, Headers = headers });
        });

        var document = await Page.GotoAsync(url);
        Assert.NotNull(document);
        Assert.Null(await document.HeaderValueAsync("Server-Timing"));
        var policy = await document.HeaderValueAsync("Content-Security-Policy");
        Assert.Contains("style-src 'self' 'nonce-", policy);
        Assert.DoesNotContain("'unsafe-inline'", policy);

        var body = Page.Locator("body");
        var dialog = Page.GetByRole(AriaRole.Dialog);
        await Page.GetByRole(AriaRole.Button, new() { Name = "Register Environment" }).ClickAsync();
        await Expect(dialog).ToBeVisibleAsync();
        await Expect(body).ToHaveCSSAsync("overflow", "hidden");

        var applied = await Page.Locator("link[rel=stylesheet], style").EvaluateAllAsync<bool[]>("styles => styles.map(style => !!style.sheet)");
        Assert.NotEmpty(applied);
        Assert.All(applied, Assert.True);

        await Page.Keyboard.PressAsync("Escape");
        await Expect(dialog).ToBeHiddenAsync();
        await Expect(body).Not.ToHaveCSSAsync("overflow", "hidden");
    }
}
