using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

public sealed class EnvironmentNavigationTests(AppHostFixture fixture) : E2ETestBase(fixture)
{
    private static readonly string[] OrderSubjects = ["orders"];

    [Fact]
    public async Task BackToAnotherEnvironment_DismissesStreamPurge()
    {
        var purge = Page.GetByRole(AriaRole.Button, new() { Name = "Purge", Exact = true });
        var selector = await OpenOrdersInSecondEnvironmentAsync();

        await purge.ClickAsync();
        await ExpectBackToDismissConfirmationAsync(selector, "Purge Stream");
    }

    [Fact]
    public async Task BackToAnotherEnvironment_DismissesKeyDeletion()
    {
        const string path = "/kv/buckets/orders/keys/test";
        await Page.RouteAsync("**/api/environments/*" + path, route => route.FulfillAsync(new()
        {
            Json = new { key = "test", value = "YQ==", revision = 1, operation = "Put", size = 1, createdAt = "2026-01-01T00:00:00Z" }
        }));
        await Page.RouteAsync("**/api/environments/*" + path + "/history", route =>
            route.FulfillAsync(new() { Json = new { items = Array.Empty<object>() } }));
        var delete = Page.GetByRole(AriaRole.Button, new() { Name = "Delete", Exact = true });
        var selector = await OpenBookmarkInSecondEnvironmentAsync(path, "KvKey", "orders/test", delete);

        await delete.ClickAsync();
        await ExpectBackToDismissConfirmationAsync(selector, "Delete Key");
    }

    private async Task ExpectBackToDismissConfirmationAsync(ILocator selector, string title)
    {
        var dialog = Page.GetByRole(AriaRole.Dialog, new() { Name = title });
        await Expect(dialog).ToBeVisibleAsync();

        await Page.GoBackAsync();
        await Expect(selector).ToHaveValueAsync("Alpha");
        await Expect(dialog).ToBeHiddenAsync();
    }

    [Fact]
    public async Task BackToSameStreamInAnotherEnvironment_DiscardsEdit()
    {
        var selector = await OpenOrdersInSecondEnvironmentAsync();
        var edit = Page.GetByRole(AriaRole.Button, new() { Name = "Edit", Exact = true });
        await edit.ClickAsync();
        var dialog = Page.GetByRole(AriaRole.Dialog, new() { Name = "Update Stream" });
        var description = dialog.GetByLabel("Description");
        await Expect(description).ToHaveValueAsync("Beta configuration");
        await description.FillAsync("Beta draft");

        await Page.GoBackAsync();
        await Expect(selector).ToHaveValueAsync("Alpha");
        await Expect(dialog).ToBeHiddenAsync();

        await edit.ClickAsync();
        await Expect(description).ToHaveValueAsync("Alpha configuration");
    }

    [Fact]
    public async Task BackToSameBucketInAnotherEnvironment_DiscardsUpload()
    {
        await Page.RouteAsync("**/api/environments/*/objectstore/buckets/uploads/objects",
            route => route.FulfillAsync(new() { Json = new { items = Array.Empty<object>() } }));
        var upload = Page.GetByRole(AriaRole.Button, new() { Name = "Upload Object" });
        var selector = await OpenBookmarkInSecondEnvironmentAsync(
            "/objectstore/buckets/uploads", "ObjectBucket", "uploads", upload);
        await upload.ClickAsync();
        var dialog = Page.GetByRole(AriaRole.Dialog, new() { Name = "Upload Object" });
        var name = dialog.GetByLabel("Object Name");
        var file = dialog.GetByLabel("Object file");
        await name.FillAsync("beta.txt");
        await file.SetInputFilesAsync(new FilePayload
        {
            Name = "beta.txt",
            MimeType = "text/plain",
            Buffer = "Beta only"u8.ToArray()
        });
        var submit = dialog.GetByRole(AriaRole.Button, new() { Name = "Upload", Exact = true });
        await Expect(submit).ToBeEnabledAsync();

        await Page.GoBackAsync();
        await Expect(selector).ToHaveValueAsync("Alpha");
        await Expect(dialog).ToBeHiddenAsync();

        await upload.ClickAsync();
        await Expect(name).ToHaveValueAsync("");
        await Expect(file).ToHaveValueAsync("");
        await Expect(submit).ToBeDisabledAsync();
    }

    private async Task<ILocator> OpenOrdersInSecondEnvironmentAsync()
    {
        const string path = "/jetstream/streams/orders";
        await Page.RouteAsync($"**/api/environments/*{path}", route =>
        {
            var description = route.Request.Url.Contains("/alpha/", StringComparison.Ordinal)
                ? "Alpha configuration" : "Beta configuration";
            return route.FulfillAsync(new()
            {
                Json = new
                {
                    info = new { name = "orders", subjects = OrderSubjects, messages = 0, bytes = 0, consumerCount = 0 },
                    config = new
                    {
                        name = "orders",
                        description,
                        subjects = OrderSubjects,
                        replicas = 1,
                        retentionPolicy = "Limits",
                        storageType = "File",
                        discardPolicy = "Old",
                        maxMessages = -1,
                        maxBytes = -1
                    },
                    consumers = Array.Empty<object>()
                }
            });
        });
        await Page.RouteAsync($"**/api/environments/*{path}/messages*", route =>
            route.FulfillAsync(new() { Json = Array.Empty<object>() }));
        return await OpenBookmarkInSecondEnvironmentAsync(path, "Stream", "orders",
            Page.GetByRole(AriaRole.Button, new() { Name = "Edit", Exact = true }));
    }

    private async Task<ILocator> OpenBookmarkInSecondEnvironmentAsync(
        string path, string resourceType, string resourceId, ILocator ready)
    {
        var environments = new[]
        {
            new { id = "alpha", name = "Alpha", connectionStatus = "Available" },
            new { id = "beta", name = "Beta", connectionStatus = "Available" }
        };
        await Page.RouteAsync("**/api/environments?*", route => route.FulfillAsync(new()
        {
            Json = new { items = environments, hasNext = false }
        }));
        foreach (var environment in environments)
        {
            await Page.RouteAsync($"**/api/environments/{environment.id}",
                route => route.FulfillAsync(new() { Json = environment }));
        }
        await Page.RouteAsync("**/api/search?*", route => route.FulfillAsync(new()
        {
            Json = new[] { new { displayName = "Beta bookmark", environmentId = "beta", resourceType, resourceId } }
        }));

        await LoginAsAdminAsync(path);
        var selector = Page.GetByPlaceholder("Select environment");
        await selector.ClickAsync();
        await Page.GetByRole(AriaRole.Option, new() { Name = "Alpha" }).ClickAsync();
        await Expect(selector).ToHaveValueAsync("Alpha");
        await Expect(Page).ToHaveURLAsync($"{Fixture.FrontendUrl}{path}?environmentId=alpha");
        await Expect(ready).ToBeVisibleAsync();
        await Page.GetByRole(AriaRole.Button, new() { Name = "Search bookmarks" }).ClickAsync();
        await Page.GetByPlaceholder("Search bookmarks...").FillAsync("Beta bookmark");
        await Page.GetByRole(AriaRole.Option, new() { Name = "Beta bookmark" }).ClickAsync();
        await Expect(selector).ToHaveValueAsync("Beta");
        await Expect(Page).ToHaveURLAsync($"{Fixture.FrontendUrl}{path}?environmentId=beta");
        await Expect(ready).ToBeVisibleAsync();
        return selector;
    }
}
