using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

/// <summary>
/// E2E tests for Key-Value store management using a real NATS instance.
/// </summary>
public sealed class KeyValueTests(AppHostFixture fixture) : E2ETestBase(fixture)
{
    private static readonly string[] HistoryValues = ["v1", "v2", "v3"];

    [Fact]
    public async Task KvPage_ShowsNoEnvironmentMessage_WhenNoEnvironmentSelected()
    {
        await LoginWithoutSelectedEnvironmentAsync("/kv/buckets");

        await Expect(Page.GetByText("Select an environment to view KV buckets"))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task CreateBucket_WhenInitialListArrivesLate_ShowsNewBucket()
    {
        var bucketName = $"e2e-late-{Guid.NewGuid():N}"[..20];
        var firstList = new TaskCompletionSource<IRoute>(TaskCreationOptions.RunContinuationsAsynchronously);
        await Page.RouteAsync("**/api/environments/*/kv/buckets", route => firstList.SetResult(route), new() { Times = 1 });

        var envId = await LoginAndSetupEnvironmentAsync("/kv/buckets");
        var pending = await firstList.Task.WaitAsync(TimeSpan.FromSeconds(10), TestContext.Current.CancellationToken);
        // Hold the pre-create snapshot until the refreshed list shows the new bucket.
        var oldList = await pending.FetchAsync();
        Assert.True(oldList.Ok);
        Assert.DoesNotContain(bucketName, await oldList.TextAsync());

        await Page.GetByRole(AriaRole.Button, new() { Name = "Create Bucket" }).ClickAsync();
        await Page.GetByLabel("Bucket Name").FillAsync(bucketName);
        var created = await Page.RunAndWaitForResponseAsync(
            () => Page.GetByRole(AriaRole.Button, new() { Name = "Create", Exact = true }).ClickAsync(),
            r => r.Request.Method == "POST" && r.Url.EndsWith($"/api/environments/{envId}/kv/buckets", StringComparison.Ordinal));
        Assert.True(created.Ok);
        await created.FinishedAsync();

        var cell = Page.GetByRole(AriaRole.Cell, new() { Name = bucketName, Exact = true });
        try
        {
            await Expect(cell).ToBeVisibleAsync(new() { Timeout = 10_000 });
        }
        finally
        {
            await pending.FulfillAsync(new() { Response = oldList });
        }
        await Expect(cell).ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task CanViewBucketDetail()
    {
        var bucketName = $"e2e-kvd-{Guid.NewGuid():N}"[..16];

        await LoginAndSetupEnvironmentAsync("/kv/buckets");

        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Key-Value Store" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Create a bucket
        await Page.GetByRole(AriaRole.Button, new() { Name = "Create Bucket" }).ClickAsync();
        await Page.GetByLabel("Bucket Name").FillAsync(bucketName);
        await Page.GetByRole(AriaRole.Button, new() { Name = "Create", Exact = true }).ClickAsync();

        // Wait for bucket to appear in the list
        await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = bucketName, Exact = true }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Wait for the form/modal to fully close before clicking
        await Page.WaitForTimeoutAsync(500);

        // Click on the bucket row to navigate to detail
        await Page.GetByRole(AriaRole.Cell, new() { Name = bucketName, Exact = true }).ClickAsync();

        // Should navigate to bucket detail (KV buckets may have KV_ prefix in NATS)
        await Expect(Page).ToHaveURLAsync(new System.Text.RegularExpressions.Regex($".*kv/buckets/.*{System.Text.RegularExpressions.Regex.Escape(bucketName)}"),
            new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task CanPutAndViewKey()
    {
        var bucketName = $"e2e-kvk-{Guid.NewGuid():N}"[..16];

        var key = $"app.{Guid.NewGuid():N}";
        var value = $"café 🚀 {Guid.NewGuid():N}";

        await LoginAndSetupEnvironmentAsync("/kv/buckets");
        await Page.GetByRole(AriaRole.Button, new() { Name = "Create Bucket" }).ClickAsync();
        await Page.GetByLabel("Bucket Name").FillAsync(bucketName);
        await Page.GetByRole(AriaRole.Button, new() { Name = "Create", Exact = true }).ClickAsync();
        await Page.GetByRole(AriaRole.Cell, new() { Name = bucketName, Exact = true }).ClickAsync();

        await Page.GetByRole(AriaRole.Button, new() { Name = "Add Key" }).ClickAsync();
        var dialog = Page.GetByRole(AriaRole.Dialog);
        await dialog.GetByLabel("Key").FillAsync(key);
        await dialog.GetByLabel("Value").FillAsync(value);
        await dialog.GetByRole(AriaRole.Button, new() { Name = "Create" }).ClickAsync();

        await Page.GetByRole(AriaRole.Cell, new() { Name = key, Exact = true }).ClickAsync();
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = key, Exact = true })).ToBeVisibleAsync();
        await Page.ReloadAsync();
        await Expect(Page.GetByText(value, new() { Exact = true })).ToBeVisibleAsync();
    }

    [Fact]
    public async Task CanDeleteKvBucket()
    {
        var bucketName = $"e2e-kvdel-{Guid.NewGuid():N}"[..16];

        var envId = await LoginAndSetupEnvironmentAsync("/kv/buckets");
        var bucketsPath = $"/api/environments/{envId}/kv/buckets";
        bool IsBucketList(IResponse response) =>
            response.Request.Method == "GET" && new Uri(response.Url).AbsolutePath == bucketsPath;

        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Key-Value Store" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Create a bucket
        await Page.GetByRole(AriaRole.Button, new() { Name = "Create Bucket" }).ClickAsync();
        await Page.GetByLabel("Bucket Name").FillAsync(bucketName);
        await Page.GetByRole(AriaRole.Button, new() { Name = "Create", Exact = true }).ClickAsync();

        // Wait for bucket to appear
        await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = bucketName, Exact = true }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
        await Expect(Page.GetByRole(AriaRole.Dialog)).ToHaveCountAsync(0);

        // Click the delete button (trash icon) in the bucket row
        var bucketRow = Page.GetByRole(AriaRole.Row).Filter(new() { HasText = bucketName });
        await bucketRow.GetByRole(AriaRole.Button, new() { Name = $"Delete {bucketName}" }).ClickAsync();

        // Confirm deletion in the modal
        var dialog = Page.GetByRole(AriaRole.Dialog, new() { Name = "Delete Bucket", Exact = true });
        var delete = dialog.GetByRole(AriaRole.Button, new() { Name = "Delete", Exact = true });
        await Expect(delete).ToBeDisabledAsync();
        await dialog.GetByLabel($"Type {bucketName} to confirm").FillAsync(bucketName);
        await delete.ClickAsync();

        await Expect(bucketRow).ToHaveCountAsync(0);
        var afterReload = await Page.RunAndWaitForResponseAsync(() => Page.ReloadAsync(), IsBucketList);
        Assert.Equal(200, afterReload.Status);
        await Expect(Page.GetByRole(AriaRole.Button, new() { Name = "Create Bucket" })).ToBeVisibleAsync();
        var items = (await afterReload.JsonAsync())!.Value.GetProperty("items");
        var loaded = items.GetArrayLength() == 0
            ? Page.GetByText("No KV buckets found in this environment", new() { Exact = true })
            : Page.GetByRole(AriaRole.Cell, new() { Name = items[0].GetProperty("bucketName").GetString(), Exact = true });
        await Expect(loaded).ToBeVisibleAsync(new() { Timeout = 10_000 });
        await Expect(bucketRow).ToHaveCountAsync(0);
        Assert.DoesNotContain(items.EnumerateArray(), item => item.GetProperty("bucketName").GetString() == bucketName);
    }

    [Fact]
    public async Task KvBucketsList_DoesNotShowObjectStoreBuckets()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            // Create an Object Store bucket (creates an internal OBJ_ stream that may leak into KV)
            var objBucketName = $"e2e-obj-{Guid.NewGuid():N}"[..16];
            var objResponse = await httpClient.PostAsync($"/api/environments/{envId}/objectstore/buckets",
                new StringContent($$"""{"bucketName":"{{objBucketName}}"}""",
                    System.Text.Encoding.UTF8, "application/json"),
                ct);
            objResponse.EnsureSuccessStatusCode();

            // Fetch the KV buckets list via API
            var kvResponse = await httpClient.GetAsync($"/api/environments/{envId}/kv/buckets", ct);
            kvResponse.EnsureSuccessStatusCode();
            var kvBody = await kvResponse.Content.ReadAsStringAsync(ct);

            // The OBJ_ bucket should NOT appear in the KV listing
            Assert.DoesNotContain(objBucketName, kvBody);
        }
    }

    [Fact]
    public async Task CanGetKeyHistory()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            // Create a bucket with history=5
            var bucketName = $"e2e-hist-{Guid.NewGuid():N}"[..16];
            var createResponse = await httpClient.PostAsync($"/api/environments/{envId}/kv/buckets",
                new StringContent($$"""{"bucketName":"{{bucketName}}","history":5}""",
                    System.Text.Encoding.UTF8, "application/json"),
                ct);
            createResponse.EnsureSuccessStatusCode();

            // Put the same key multiple times to generate history
            var valuesB64 = HistoryValues
                .Select(v => Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(v)));
            foreach (var b64 in valuesB64)
            {
                var putResponse = await httpClient.PutAsync(
                    $"/api/environments/{envId}/kv/buckets/{bucketName}/keys/versioned",
                    new StringContent($$"""{"value":"{{b64}}"}""",
                        System.Text.Encoding.UTF8, "application/json"),
                    ct);
                putResponse.EnsureSuccessStatusCode();
            }

            // Fetch history
            var histResponse = await httpClient.GetAsync(
                $"/api/environments/{envId}/kv/buckets/{bucketName}/keys/versioned/history",
                ct);
            histResponse.EnsureSuccessStatusCode();
            var histBody = await histResponse.Content.ReadAsStringAsync(ct);
            var histDoc = System.Text.Json.JsonDocument.Parse(histBody);

            // History should contain 3 entries
            Assert.Equal(3, histDoc.RootElement.GetProperty("items").GetArrayLength());
        }
    }

    [Fact]
    public async Task CanSearchKeys()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var bucketName = $"e2e-srch-{Guid.NewGuid():N}"[..16];
            var createResponse = await httpClient.PostAsync($"/api/environments/{envId}/kv/buckets",
                new StringContent($$"""{"bucketName":"{{bucketName}}","history":1}""",
                    System.Text.Encoding.UTF8, "application/json"),
                ct);
            createResponse.EnsureSuccessStatusCode();

            // Put keys with different prefixes
            foreach (var key in new[] { "app.name", "app.version", "db.host" })
            {
                var b64 = Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes("value"));
                using var putResponse = await httpClient.PutAsync(
                    $"/api/environments/{envId}/kv/buckets/{bucketName}/keys/{key}",
                    new StringContent($$"""{"value":"{{b64}}"}""",
                        System.Text.Encoding.UTF8, "application/json"),
                    ct);
                putResponse.EnsureSuccessStatusCode();
            }

            // Search for "app" keys only
            var searchResponse = await httpClient.GetAsync(
                $"/api/environments/{envId}/kv/buckets/{bucketName}/keys?search=app",
                ct);
            searchResponse.EnsureSuccessStatusCode();
            var body = await searchResponse.Content.ReadAsStringAsync(ct);
            var doc = System.Text.Json.JsonDocument.Parse(body);

            var items = doc.RootElement.GetProperty("items");
            var keys = items.EnumerateArray().Select(item => item.GetProperty("key").GetString()).Order();
            Assert.Equal(["app.name", "app.version"], keys);
        }
    }

    [Fact]
    public async Task CanDeleteKeyViaApi()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var bucketName = $"e2e-del-{Guid.NewGuid():N}"[..16];
            await httpClient.PostAsync($"/api/environments/{envId}/kv/buckets",
                new StringContent($$"""{"bucketName":"{{bucketName}}","history":1}""",
                    System.Text.Encoding.UTF8, "application/json"),
                ct);

            var b64 = Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes("to-delete"));
            await httpClient.PutAsync(
                $"/api/environments/{envId}/kv/buckets/{bucketName}/keys/temp-key",
                new StringContent($$"""{"value":"{{b64}}"}""",
                    System.Text.Encoding.UTF8, "application/json"),
                ct);

            // Delete without X-Confirm should fail
            var noConfirm = await httpClient.DeleteAsync(
                $"/api/environments/{envId}/kv/buckets/{bucketName}/keys/temp-key",
                ct);
            Assert.Equal(System.Net.HttpStatusCode.BadRequest, noConfirm.StatusCode);

            // Delete with X-Confirm should succeed
            var req = new HttpRequestMessage(HttpMethod.Delete,
                $"/api/environments/{envId}/kv/buckets/{bucketName}/keys/temp-key");
            req.Headers.Add("X-Confirm", "true");
            var confirmed = await httpClient.SendAsync(req, ct);
            Assert.Equal(System.Net.HttpStatusCode.NoContent, confirmed.StatusCode);

            // Key should be gone
            var getResponse = await httpClient.GetAsync(
                $"/api/environments/{envId}/kv/buckets/{bucketName}/keys/temp-key",
                ct);
            Assert.Equal(System.Net.HttpStatusCode.NotFound, getResponse.StatusCode);
        }
    }

    [Fact]
    public async Task PutKey_WithWrongExpectedRevision_Returns409()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var bucketName = $"e2e-occ-{Guid.NewGuid():N}"[..16];
            await httpClient.PostAsync($"/api/environments/{envId}/kv/buckets",
                new StringContent($$"""{"bucketName":"{{bucketName}}","history":1}""",
                    System.Text.Encoding.UTF8, "application/json"),
                ct);

            // Put initial value
            var b64 = Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes("initial"));
            await httpClient.PutAsync(
                $"/api/environments/{envId}/kv/buckets/{bucketName}/keys/occ-key",
                new StringContent($$"""{"value":"{{b64}}"}""",
                    System.Text.Encoding.UTF8, "application/json"),
                ct);

            // Try to update with wrong expectedRevision
            var b64v2 = Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes("conflict"));
            var conflictResponse = await httpClient.PutAsync(
                $"/api/environments/{envId}/kv/buckets/{bucketName}/keys/occ-key",
                new StringContent($$"""{"value":"{{b64v2}}","expectedRevision":999}""",
                    System.Text.Encoding.UTF8, "application/json"),
                ct);

            Assert.Equal(System.Net.HttpStatusCode.Conflict, conflictResponse.StatusCode);
        }
    }
}
