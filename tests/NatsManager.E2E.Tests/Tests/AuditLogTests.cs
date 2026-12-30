using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

/// <summary>
/// E2E tests for the Audit Log page.
/// </summary>
[Collection(SerialCollection.Name)]
public sealed partial class AuditLogTests(AppHostFixture fixture) : E2ETestBase(fixture)
{
    [System.Text.RegularExpressions.GeneratedRegex(".*/audit")]
    private static partial System.Text.RegularExpressions.Regex AuditUrl();

    private async Task IncludeGlobalEventsAsync()
    {
        var scope = Page.GetByRole(AriaRole.Combobox, new() { Name = "Scope", Exact = true });
        await scope.SelectOptionAsync(new SelectOptionValue { Label = "All environments and global events" });
        await Expect(scope).ToHaveValueAsync("all");
    }

    [Fact]
    public async Task AuditPage_ShowsLoginEvent()
    {
        await LoginAsAdminAsync("/audit");
        await IncludeGlobalEventsAsync();

        var login = Page.GetByRole(AriaRole.Row).Filter(new() { HasText = "Login" })
            .Filter(new() { HasText = "admin" }).Filter(new() { HasText = "Success" });
        await Expect(login.First).ToBeVisibleAsync();
    }

    [Theory]
    [InlineData("Action type", "Login")]
    [InlineData("Resource type", "Environment")]
    public async Task AuditPage_FiltersDistinctEvents(string filter, string option)
    {
        var envName = $"e2e-alog-{Guid.NewGuid():N}"[..18];
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient)
        using (handler)
        {
            await RegisterNatsEnvironmentAsync(httpClient, envName);
        }

        await LoginAsAdminAsync("/audit");
        await IncludeGlobalEventsAsync();
        var rows = Page.GetByRole(AriaRole.Row);
        var created = rows.Filter(new() { HasText = envName });
        var login = rows.Filter(new() { HasText = "Login" });
        await Expect(created).ToBeVisibleAsync();
        await Expect(login.First).ToBeVisibleAsync();

        await Page.GetByRole(AriaRole.Combobox, new() { Name = filter, Exact = true }).ClickAsync();
        await Page.GetByRole(AriaRole.Option, new() { Name = option, Exact = true }).ClickAsync();

        await Expect(option == "Login" ? created : login).ToHaveCountAsync(0);
        await Expect(option == "Login" ? login.First : created).ToBeVisibleAsync();
    }

    [Fact]
    public async Task AuditPage_ShowsEnvironmentCreateEvent_AfterRegistration()
    {
        var ct = TestContext.Current.CancellationToken;
        // Register an environment first to generate an audit event
        var envName = $"e2e-audit-{Guid.NewGuid():N}"[..18];

        await LoginAsAdminAsync("/environments");
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Environments" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        await Page.GetByRole(AriaRole.Button, new() { Name = "Register Environment" }).ClickAsync();
        await Page.GetByLabel("Name").FillAsync(envName);
        await Page.GetByLabel("Server URL").FillAsync(Fixture.NatsUrl);
        await Page.GetByRole(AriaRole.Button, new() { Name = "Register", Exact = true }).ClickAsync();

        await FilterEnvironmentsAsync(envName);

        await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = envName, Exact = true }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        int? eventPage = null;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient)
        using (handler)
        {
            var totalPages = 1;
            for (var page = 1; page <= totalPages; page++)
            {
                var response = await httpClient.GetAsync($"/api/audit/events?page={page}&pageSize=50", ct);
                response.EnsureSuccessStatusCode();

                var payload = await response.Content.ReadAsStringAsync(ct);
                using var document = System.Text.Json.JsonDocument.Parse(payload);
                var root = document.RootElement;
                var totalCount = root.GetProperty("totalCount").GetInt32();
                var pageSize = root.GetProperty("pageSize").GetInt32();
                totalPages = Math.Max(totalPages, (int)Math.Ceiling(totalCount / (double)pageSize));

                if (!payload.Contains(envName, StringComparison.Ordinal))
                {
                    continue;
                }

                eventPage = page;
                break;
            }
        }

        Assert.NotNull(eventPage);

        // Navigate to audit log via sidebar (SPA navigation)
        await Page.GetByRole(AriaRole.Link, new() { Name = "Audit Log", Exact = true }).ClickAsync();
        await Expect(Page).ToHaveURLAsync(AuditUrl(),
            new() { Timeout = 10_000 });
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Audit Log" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        await IncludeGlobalEventsAsync();

        if (eventPage > 1)
        {
            await Page.GetByRole(AriaRole.Button, new() { Name = eventPage.Value.ToString() }).ClickAsync();
        }

        // Should see the environment name in the audit table (Create event)
        await Expect(Page.GetByRole(AriaRole.Row).Filter(new() { HasText = envName }).First)
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task AuditEvents_ShowActualActorName_NotSystem()
    {
        var ct = TestContext.Current.CancellationToken;
        // Perform an action as admin and verify the actor is "admin", not "System"
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-actor-{Guid.NewGuid():N}"[..18];
            await RegisterNatsEnvironmentAsync(httpClient, envName);

            // Fetch audit events and find the one for our environment
            var auditResponse = await httpClient.GetAsync("/api/audit/events?pageSize=100", ct);
            auditResponse.EnsureSuccessStatusCode();
            var auditBody = await auditResponse.Content.ReadAsStringAsync(ct);

            // The audit event for creating the environment should have actor "Administrator" (display name), not "System"
            var doc = System.Text.Json.JsonDocument.Parse(auditBody);
            var events = doc.RootElement.GetProperty("items");

            bool foundWithCorrectActor = false;
            foreach (var evt in events.EnumerateArray())
            {
                var resourceName = evt.GetProperty("resourceName").GetString() ?? "";
                if (resourceName.Contains(envName))
                {
                    var actorName = evt.GetProperty("actorName").GetString();
                    Assert.Equal("Administrator", actorName);
                    foundWithCorrectActor = true;
                    break;
                }
            }

            Assert.True(foundWithCorrectActor, $"Did not find audit event with environment name '{envName}'");
        }
    }

    [Fact]
    public async Task DeleteEnvironment_AuditShowsName()
    {
        var ct = TestContext.Current.CancellationToken;
        var envName = $"e2e-adel-{Guid.NewGuid():N}"[..18];

        // Use API to create and delete environment
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient)
        using (handler)
        {
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            // Delete the environment via API
            var deleteResponse = await httpClient.DeleteAsync($"/api/environments/{envId}", ct);
            deleteResponse.EnsureSuccessStatusCode();

            // Verify audit log shows the environment name (not GUID) for the delete event
            var auditResponse = await httpClient.GetAsync("/api/audit/events?pageSize=50", ct);
            var auditBody = await auditResponse.Content.ReadAsStringAsync(ct);

            // The Delete audit event should contain the environment name, not just the GUID
            Assert.Contains(envName, auditBody);
        }

        // Also verify via UI
        await LoginAsAdminAsync("/audit");
        await IncludeGlobalEventsAsync();
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Audit Log" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Find the Delete row with the environment name
        var deleteRow = Page.GetByRole(AriaRole.Row).Filter(new() { HasText = "Delete" }).Filter(new() { HasText = envName });
        await Expect(deleteRow.First).ToBeVisibleAsync(new() { Timeout = 10_000 });
    }
}
