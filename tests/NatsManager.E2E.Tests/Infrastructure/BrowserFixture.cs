using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

[assembly: AssemblyFixture(typeof(BrowserFixture))]

namespace NatsManager.E2E.Tests.Infrastructure;

/// <summary>
/// Installs Chromium, starts the Playwright driver and launches the browser once for the whole
/// assembly. Doing this per test cost more than most of the tests themselves. Isolation comes
/// from the browser context, which <see cref="E2ETestBase"/> still creates for every test.
/// </summary>
public sealed class BrowserFixture : IAsyncLifetime
{
    // Started on first use, so runs that need no browser do not pay for one.
    private static readonly Lazy<Task<(IPlaywright Playwright, IBrowser Browser)>> Shared = new(LaunchAsync);

    public static async Task<IBrowser> GetBrowserAsync() => (await Shared.Value).Browser;

    public ValueTask InitializeAsync() => ValueTask.CompletedTask;

    public async ValueTask DisposeAsync()
    {
        // A failed launch has already failed the tests that asked for it.
        if (!Shared.IsValueCreated || !Shared.Value.IsCompletedSuccessfully)
        {
            return;
        }

        var (playwright, browser) = await Shared.Value;
        await browser.CloseAsync();
        playwright.Dispose();
    }

    private static async Task<(IPlaywright Playwright, IBrowser Browser)> LaunchAsync()
    {
        var exitCode = Microsoft.Playwright.Program.Main(["install", "chromium"]);
        if (exitCode != 0)
        {
            throw new InvalidOperationException($"Playwright browser install failed with exit code {exitCode}");
        }

        var playwright = await Playwright.CreateAsync();
        var browser = await playwright.Chromium.LaunchAsync(new BrowserTypeLaunchOptions
        {
            Headless = true,
        });

        return (playwright, browser);
    }
}
