using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

/// <summary>
/// E2E tests for Object Store management using a real NATS instance.
/// </summary>
public sealed class ObjectStoreTests(AppHostFixture fixture) : E2ETestBase(fixture)
{
    [Fact]
    public async Task ObjectStorePage_ShowsNoEnvironmentMessage_WhenNoEnvironmentSelected()
    {
        await LoginWithoutSelectedEnvironmentAsync("/objectstore/buckets");

        await Expect(Page.GetByText("Select an environment to view object store buckets"))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task CanViewObjectStoreBucketDetail()
    {
        var bucketName = $"e2e-objd-{Guid.NewGuid():N}"[..16];

        await LoginAndSetupEnvironmentAsync("/objectstore/buckets");

        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Object Store" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Create a bucket
        await Page.GetByRole(AriaRole.Button, new() { Name = "Create Bucket" }).ClickAsync();
        await Page.GetByLabel("Bucket Name").FillAsync(bucketName);
        await Page.GetByRole(AriaRole.Button, new() { Name = "Create", Exact = true }).ClickAsync();

        // Click on the bucket (wait for form to close first)
        var bucketCell = Page.GetByRole(AriaRole.Cell, new() { Name = bucketName, Exact = true });
        await Expect(bucketCell).ToBeVisibleAsync(new() { Timeout = 10_000 });
        await Page.WaitForTimeoutAsync(500);
        await bucketCell.ClickAsync();

        // Should navigate to bucket detail showing the bucket name in the heading
        await Expect(Page).ToHaveURLAsync(new System.Text.RegularExpressions.Regex($".*objectstore/buckets/{bucketName}"),
            new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task CanDeleteObjectStoreBucket()
    {
        var bucketName = $"e2e-objx-{Guid.NewGuid():N}"[..16];

        await LoginAndSetupEnvironmentAsync("/objectstore/buckets");

        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Object Store" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Create a bucket
        await Page.GetByRole(AriaRole.Button, new() { Name = "Create Bucket" }).ClickAsync();
        await Page.GetByLabel("Bucket Name").FillAsync(bucketName);
        await Page.GetByRole(AriaRole.Button, new() { Name = "Create", Exact = true }).ClickAsync();

        // Wait for bucket to appear
        await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = bucketName, Exact = true }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
        await Page.GetByRole(AriaRole.Button, new() { Name = $"Delete bucket {bucketName}", Exact = true }).ClickAsync();
        var dialog = Page.GetByRole(AriaRole.Dialog, new() { Name = "Delete Bucket", Exact = true });
        await Expect(dialog).ToContainTextAsync(bucketName);
        var delete = dialog.GetByRole(AriaRole.Button, new() { Name = "Delete", Exact = true });
        await Expect(delete).ToBeDisabledAsync();
        await dialog.GetByLabel($"Type {bucketName} to confirm").FillAsync(bucketName);
        await delete.ClickAsync();

        await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = bucketName, Exact = true }))
            .ToBeHiddenAsync(new() { Timeout = 15_000 });
    }

    [Fact]
    public async Task ConfirmDelete_RemovesOnlyTheNamedObject()
    {
        var ct = TestContext.Current.CancellationToken;
        var envId = await LoginAndSetupEnvironmentAsync("/objectstore/buckets");
        var bucket = $"e2e-safe-{Guid.NewGuid():N}"[..18];
        var path = $"/api/environments/{envId}/objectstore/buckets";
        var (client, handler) = await CreateAuthenticatedHttpClientAsync();
        using (client)
        using (handler)
        {
            var create = await client.PostAsync(path, new StringContent($$"""{"bucketName":"{{bucket}}"}""",
                System.Text.Encoding.UTF8, "application/json"),
                ct);
            create.EnsureSuccessStatusCode();
            const string target = "report#2?final";
            foreach (var name in new[] { "report", target })
            {
                var response = await client.PostAsync($"{path}/{bucket}/objects/{Uri.EscapeDataString(name)}/upload",
                    new ByteArrayContent("content"u8.ToArray()) { Headers = { { "Content-Type", "application/octet-stream" } } },
                    ct);
                response.EnsureSuccessStatusCode();
            }
            await NavigateAsync($"/objectstore/buckets/{bucket}");
            var remove = Page.GetByRole(AriaRole.Button, new() { Name = $"Delete object {target}", Exact = true });
            var dialog = Page.GetByRole(AriaRole.Dialog, new() { Name = "Delete Object", Exact = true });
            await remove.ClickAsync();
            await Expect(dialog).ToContainTextAsync(target);
            await dialog.GetByRole(AriaRole.Button, new() { Name = "Cancel" }).ClickAsync();
            await Expect(dialog).ToBeHiddenAsync();
            await remove.ClickAsync();
            var delete = dialog.GetByRole(AriaRole.Button, new() { Name = "Delete", Exact = true });
            var confirmation = dialog.GetByLabel($"Type {target} to confirm");
            await confirmation.FillAsync("report");
            await Expect(delete).ToBeDisabledAsync();
            await confirmation.FillAsync(target);
            var deleted = await Page.RunAndWaitForResponseAsync(
                () => delete.ClickAsync(),
                r => r.Request.Method == "DELETE" && r.Url.Contains($"/{bucket}/objects/"));
            Assert.True(deleted.Ok);
            await Page.ReloadAsync();
            await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = "report", Exact = true })).ToBeVisibleAsync();
            await Expect(remove).ToHaveCountAsync(0);
        }
    }

    [Theory]
    [InlineData("report#2%23.txt")]
    [InlineData("reports%2Ffinal.txt")]
    public async Task CanUploadAndDownloadObject(string name)
    {
        var ct = TestContext.Current.CancellationToken;
        var envId = await LoginAndSetupEnvironmentAsync("/objectstore/buckets");
        var bucket = $"e2e-upd-{Guid.NewGuid():N}"[..16];
        byte[] content = [0, 1, 255, 13, 10];
        var (client, handler) = await CreateAuthenticatedHttpClientAsync();
        using (client)
        using (handler)
        {
            var path = $"/api/environments/{envId}/objectstore/buckets";
            var create = await client.PostAsync(path, new StringContent($$"""{"bucketName":"{{bucket}}"}""",
                System.Text.Encoding.UTF8, "application/json"),
                ct);
            create.EnsureSuccessStatusCode();
            var upload = await client.PostAsync($"{path}/{bucket}/objects/{Uri.EscapeDataString(name)}/upload",
                new ByteArrayContent(content) { Headers = { { "Content-Type", "application/octet-stream" } } },
                ct);
            Assert.Equal(System.Net.HttpStatusCode.Created, upload.StatusCode);
        }

        await NavigateAsync($"/objectstore/buckets/{bucket}");
        await Page.GetByRole(AriaRole.Cell, new() { Name = name, Exact = true }).ClickAsync();
        var link = Page.GetByRole(AriaRole.Link, new() { Name = "Download" });
        await Expect(link).ToBeVisibleAsync();
        var download = await Page.RunAndWaitForDownloadAsync(() => link.ClickAsync());
        Assert.Equal(name, download.SuggestedFilename);
        await using var stream = await download.CreateReadStreamAsync();
        using var buffer = new MemoryStream();
        await stream.CopyToAsync(buffer, ct);
        Assert.Equal(content, buffer.ToArray());
    }

    [Fact]
    public async Task CanGetObjectDetail()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var bucketName = $"e2e-det-{Guid.NewGuid():N}"[..16];
            await httpClient.PostAsync($"/api/environments/{envId}/objectstore/buckets",
                new StringContent($$"""{"bucketName":"{{bucketName}}"}""",
                    System.Text.Encoding.UTF8, "application/json"),
                ct);

            var content = System.Text.Encoding.UTF8.GetBytes("detail test data");
            await httpClient.PostAsync(
                $"/api/environments/{envId}/objectstore/buckets/{bucketName}/objects/detail.txt/upload",
                new ByteArrayContent(content) { Headers = { { "Content-Type", "application/octet-stream" } } },
                ct);

            // Get object detail
            var detailResponse = await httpClient.GetAsync(
                $"/api/environments/{envId}/objectstore/buckets/{bucketName}/objects/detail.txt",
                ct);
            detailResponse.EnsureSuccessStatusCode();
            var body = await detailResponse.Content.ReadAsStringAsync(ct);
            var doc = System.Text.Json.JsonDocument.Parse(body);

            Assert.Equal("detail.txt", doc.RootElement.GetProperty("name").GetString());
            Assert.Equal(content.Length, doc.RootElement.GetProperty("size").GetInt64());
        }
    }

    [Fact]
    public async Task CanDeleteObjectViaApi()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var bucketName = $"e2e-odel-{Guid.NewGuid():N}"[..16];
            await httpClient.PostAsync($"/api/environments/{envId}/objectstore/buckets",
                new StringContent($$"""{"bucketName":"{{bucketName}}"}""",
                    System.Text.Encoding.UTF8, "application/json"),
                ct);

            var content = System.Text.Encoding.UTF8.GetBytes("to delete");
            await httpClient.PostAsync(
                $"/api/environments/{envId}/objectstore/buckets/{bucketName}/objects/temp.txt/upload",
                new ByteArrayContent(content) { Headers = { { "Content-Type", "application/octet-stream" } } },
                ct);

            // Delete without X-Confirm should fail
            var noConfirm = await httpClient.DeleteAsync(
                $"/api/environments/{envId}/objectstore/buckets/{bucketName}/objects/temp.txt",
                ct);
            Assert.Equal(System.Net.HttpStatusCode.BadRequest, noConfirm.StatusCode);

            // Delete with X-Confirm should succeed
            var req = new HttpRequestMessage(HttpMethod.Delete,
                $"/api/environments/{envId}/objectstore/buckets/{bucketName}/objects/temp.txt");
            req.Headers.Add("X-Confirm", "true");
            var confirmed = await httpClient.SendAsync(req, ct);
            Assert.Equal(System.Net.HttpStatusCode.NoContent, confirmed.StatusCode);

            // Object should be gone (null info)
            var getResponse = await httpClient.GetAsync(
                $"/api/environments/{envId}/objectstore/buckets/{bucketName}/objects/temp.txt",
                ct);
            Assert.Equal(System.Net.HttpStatusCode.NotFound, getResponse.StatusCode);
        }
    }

    [Fact]
    public async Task GetNonExistentObject_Returns404()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var bucketName = $"e2e-404-{Guid.NewGuid():N}"[..16];
            await httpClient.PostAsync($"/api/environments/{envId}/objectstore/buckets",
                new StringContent($$"""{"bucketName":"{{bucketName}}"}""",
                    System.Text.Encoding.UTF8, "application/json"),
                ct);

            var response = await httpClient.GetAsync(
                $"/api/environments/{envId}/objectstore/buckets/{bucketName}/objects/nonexistent",
                ct);
            Assert.Equal(System.Net.HttpStatusCode.NotFound, response.StatusCode);
        }
    }
}
