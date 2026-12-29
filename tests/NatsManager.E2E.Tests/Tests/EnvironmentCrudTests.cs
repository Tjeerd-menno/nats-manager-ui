using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

public sealed class EnvironmentCrudTests(AppHostFixture fixture) : E2ETestBase(fixture)
{
    [Fact]
    public async Task CanEditEnvironment()
    {
        var envName = $"e2e-edit-{Guid.NewGuid():N}"[..18];
        var updatedName = $"e2e-upd-{Guid.NewGuid():N}"[..18];

        await LoginAsAdminAsync("/environments");
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Environments" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Register an environment
        await Page.GetByRole(AriaRole.Button, new() { Name = "Register Environment" }).ClickAsync();
        await Page.GetByLabel("Name").FillAsync(envName);
        await Page.GetByLabel("Server URL").FillAsync(Fixture.NatsUrl);
        await Page.GetByRole(AriaRole.Button, new() { Name = "Register", Exact = true }).ClickAsync();

        await FilterEnvironmentsAsync(envName);

        await Expect(Page.GetByRole(AriaRole.Dialog, new() { Name = "Register Environment" })).ToBeHiddenAsync();
        await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = envName, Exact = true }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Open the action menu for the environment row and click Edit
        var envRow = Page.GetByRole(AriaRole.Row).Filter(new() { HasText = envName });
        await envRow.GetByRole(AriaRole.Button, new() { Name = $"Actions for {envName}" }).ClickAsync();
        await Page.GetByRole(AriaRole.Menuitem, new() { Name = "Edit" }).ClickAsync();

        var edit = Page.GetByRole(AriaRole.Dialog, new() { Name = "Edit Environment" });
        var nameField = edit.GetByLabel("Name");
        await Expect(nameField).ToHaveValueAsync(envName);
        await nameField.FillAsync(updatedName);
        var update = await Page.RunAndWaitForResponseAsync(
            () => edit.GetByRole(AriaRole.Button, new() { Name = "Update" }).ClickAsync(),
            r => r.Request.Method == "PUT" && r.Url.Contains("/api/environments/"));
        Assert.True(update.Ok, $"Update failed with HTTP {update.Status}");
        await Expect(edit).ToBeHiddenAsync();

        await FilterEnvironmentsAsync(updatedName);

        // Verify the updated name appears in the list
        await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = updatedName, Exact = true }))
            .ToBeVisibleAsync(new() { Timeout = 15_000 });
    }

    [Fact]
    public async Task CanDeleteEnvironment()
    {
        var envName = $"e2e-del-{Guid.NewGuid():N}"[..18];
        var envRow = Page.GetByRole(AriaRole.Row).Filter(new() { HasText = envName });

        var (client, handler) = await CreateAuthenticatedHttpClientAsync();
        using (client)
        using (handler)
        {
            var id = await RegisterNatsEnvironmentAsync(client, envName);
            await LoginAsAdminAsync("/environments");
            await FilterEnvironmentsAsync(envName);
            await envRow.GetByRole(AriaRole.Button, new() { Name = $"Actions for {envName}" }).ClickAsync();
            await Page.GetByRole(AriaRole.Menuitem, new() { Name = "Delete" }).ClickAsync();
            var dialog = Page.GetByRole(AriaRole.Dialog, new() { Name = "Delete environment" });
            await Expect(dialog).ToContainTextAsync(envName);
            var deletion = await Page.RunAndWaitForResponseAsync(
                () => dialog.GetByRole(AriaRole.Button, new() { Name = "Delete" }).ClickAsync(),
                r => r.Request.Method == "DELETE" && r.Url.EndsWith($"/api/environments/{id}", StringComparison.Ordinal));
            Assert.True(deletion.Ok, $"Delete failed with HTTP {deletion.Status}");
            await Expect(envRow).ToHaveCountAsync(0);
            await Expect(Page.GetByPlaceholder("Search environments...")).ToHaveValueAsync(envName);

            await Page.ReloadAsync();
            await Expect(Page.GetByText("No environments registered yet").Or(Page.GetByPlaceholder("Search environments...")))
                .ToBeVisibleAsync();
            var read = await client.GetAsync($"/api/environments/{id}", TestContext.Current.CancellationToken);
            Assert.Equal(System.Net.HttpStatusCode.NotFound, read.StatusCode);
        }
        await Expect(envRow).ToHaveCountAsync(0);
    }

    [Fact]
    public async Task CanTestConnectionForEnvironment()
    {
        var envName = $"e2e-tc-{Guid.NewGuid():N}"[..18];

        // Use API to register environment (more reliable) and test connection
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        Guid envId;
        using (httpClient)
        using (handler)
        {
            var envIdStr = await RegisterNatsEnvironmentAsync(httpClient, envName);
            envId = Guid.Parse(envIdStr);

            // Test connection via API
            var testResponse = await httpClient.PostAsync($"/api/environments/{envId}/test", null,
                TestContext.Current.CancellationToken);
            testResponse.EnsureSuccessStatusCode();
        }

        // Navigate to environments page and verify the status shows Available
        await LoginAsAdminAsync("/environments");
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Environments" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        await FilterEnvironmentsAsync(envName);

        var envRow = Page.GetByRole(AriaRole.Row).Filter(new() { HasText = envName });
        await Expect(envRow.GetByText("Available")).ToBeVisibleAsync(new() { Timeout = 15_000 });
    }

    [Fact]
    public async Task CanSearchEnvironments()
    {
        var envName1 = $"e2e-srch-{Guid.NewGuid():N}"[..18];
        var envName2 = $"e2e-other-{Guid.NewGuid():N}"[..18];

        await LoginAsAdminAsync("/environments");
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Environments" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Register two environments
        foreach (var name in new[] { envName1, envName2 })
        {
            await Page.GetByRole(AriaRole.Button, new() { Name = "Register Environment" }).ClickAsync();
            await Page.GetByLabel("Name").FillAsync(name);
            await Page.GetByLabel("Server URL").FillAsync(Fixture.NatsUrl);
            await Page.GetByRole(AriaRole.Button, new() { Name = "Register", Exact = true }).ClickAsync();
            await FilterEnvironmentsAsync(name);
            await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = name, Exact = true }))
                .ToBeVisibleAsync(new() { Timeout = 10_000 });
        }

        // Search for the first one
        await Page.GetByPlaceholder("Search environments").FillAsync("srch");

        // Should show the first env but not the second
        await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = envName1, Exact = true }))
            .ToBeVisibleAsync(new() { Timeout = 5_000 });
        await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = envName2, Exact = true })).ToHaveCountAsync(0);
    }

    [Fact]
    public async Task CanEnableDisableEnvironment()
    {
        var envName = $"e2e-enabl-{Guid.NewGuid():N}"[..18];

        await LoginAsAdminAsync("/environments");
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Environments" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Register an environment
        await Page.GetByRole(AriaRole.Button, new() { Name = "Register Environment" }).ClickAsync();
        await Page.GetByLabel("Name").FillAsync(envName);
        await Page.GetByLabel("Server URL").FillAsync(Fixture.NatsUrl);
        await Page.GetByRole(AriaRole.Button, new() { Name = "Register", Exact = true }).ClickAsync();

        await FilterEnvironmentsAsync(envName);

        await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = envName, Exact = true }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Open the action menu and click Disable
        var envRow = Page.GetByRole(AriaRole.Row).Filter(new() { HasText = envName });
        await envRow.GetByRole(AriaRole.Button, new() { Name = $"Actions for {envName}" }).ClickAsync();

        var disableResponseTask = Page.WaitForResponseAsync(r =>
            r.Request.Method == "POST" && r.Url.Contains("/enable"));
        await Page.GetByRole(AriaRole.Menuitem, new() { Name = "Disable" }).ClickAsync();
        var disableResponse = await disableResponseTask;

        // Verify API call succeeded
        Assert.True(disableResponse.Status is >= 200 and < 300,
            $"Disable API returned {disableResponse.Status}");

        // Wait for list to refresh — should show "Disabled" badge
        await Expect(envRow.GetByText("Disabled"))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Re-enable: open menu and click Enable
        await envRow.GetByRole(AriaRole.Button, new() { Name = $"Actions for {envName}" }).ClickAsync();

        var enableResponseTask = Page.WaitForResponseAsync(r =>
            r.Request.Method == "POST" && r.Url.Contains("/enable"));
        await Page.GetByRole(AriaRole.Menuitem, new() { Name = "Enable" }).ClickAsync();
        var enableResponse = await enableResponseTask;

        Assert.True(enableResponse.Status is >= 200 and < 300,
            $"Enable API returned {enableResponse.Status}");

        // "Disabled" badge should disappear after re-enabling
        await Expect(envRow.GetByText("Disabled"))
            .ToBeHiddenAsync(new() { Timeout = 10_000 });
    }
}
