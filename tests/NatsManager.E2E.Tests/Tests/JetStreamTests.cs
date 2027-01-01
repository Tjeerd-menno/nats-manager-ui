using System.Net.Http.Json;
using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

/// <summary>
/// E2E tests for JetStream stream and consumer management using a real NATS instance.
/// </summary>
public sealed class JetStreamTests(AppHostFixture fixture) : E2ETestBase(fixture)
{
    [Fact]
    public async Task StreamsPage_ShowsNoEnvironmentMessage_WhenNoEnvironmentSelected()
    {
        await LoginWithoutSelectedEnvironmentAsync("/jetstream/streams");

        await Expect(Page.GetByText("Select an environment to view streams"))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task CanViewStreamDetail()
    {
        var streamName = $"E2E-DETAIL-{Guid.NewGuid():N}"[..20];

        await CreateAndOpenStreamAsync(streamName);

        // Verify stream detail elements are visible
        await Expect(Page.GetByRole(AriaRole.Main).GetByText("Messages", new() { Exact = true })).ToBeVisibleAsync(new() { Timeout = 10_000 });
        await Expect(Page.GetByRole(AriaRole.Main).GetByText("Consumers", new() { Exact = true })).ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task Dashboard_OpensRankedStreamAndItsRelationshipMapInTheSelectedEnvironment()
    {
        var streamName = $"E2E-MAP-{Guid.NewGuid():N}"[..20];
        var envId = await LoginAndSetupEnvironmentAsync("/jetstream/streams");
        await CreateStreamAsync(streamName);
        var (client, handler) = await CreateAuthenticatedHttpClientAsync();
        using (client)
        using (handler)
        {
            // Rank ahead of the empty streams created by other tests in this shared container.
            for (var i = 0; i < 3; i++)
            {
                using var publish = await client.PostAsJsonAsync(
                    $"/api/environments/{envId}/core-nats/publish",
                    new { subject = $"{streamName}.test", payload = "map test" },
                    TestContext.Current.CancellationToken);
                publish.EnsureSuccessStatusCode();
            }
        }

        await Page.GetByRole(AriaRole.Link, new() { Name = "Dashboard" }).ClickAsync();
        var stream = Page.GetByRole(AriaRole.Link, new() { Name = streamName, Exact = true });
        await Expect(stream).ToHaveAttributeAsync("href", $"/jetstream/streams/{streamName}?environmentId={envId}",
            new() { Timeout = 10_000 });
        await stream.ClickAsync();
        await Page.GetByRole(AriaRole.Button, new() { Name = "View Relationships" }).ClickAsync();
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Relationship Map" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
        Assert.Contains($"/environments/{envId}/relationships", Page.Url);
        await Page.GetByRole(AriaRole.Button, new() { Name = "Open details" }).ClickAsync(new() { Timeout = 10_000 });
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = streamName })).ToBeVisibleAsync();
    }

    [Fact]
    public async Task CanDeleteStream()
    {
        var streamName = $"E2E-DEL-{Guid.NewGuid():N}"[..18];

        var (envId, streamCell) = await CreateAndOpenStreamAsync(streamName);

        // Click Delete button on the stream detail page
        await Page.GetByRole(AriaRole.Button, new() { Name = "Delete" }).ClickAsync();

        // Confirm deletion in the modal
        var dialog = Page.GetByRole(AriaRole.Dialog, new() { Name = "Delete Stream", Exact = true });
        var confirmDeleteBtn = dialog.GetByRole(AriaRole.Button, new() { Name = "Delete", Exact = true });
        await Expect(confirmDeleteBtn).ToBeDisabledAsync();
        await dialog.GetByLabel($"Type {streamName} to confirm").FillAsync(streamName);
        var streamsPath = $"/api/environments/{envId}/jetstream/streams";
        bool IsStreamList(IResponse response) =>
            response.Request.Method == "GET" && new Uri(response.Url).AbsolutePath == streamsPath;

        var afterDelete = await Page.RunAndWaitForResponseAsync(() => confirmDeleteBtn.ClickAsync(), IsStreamList);
        Assert.Equal(200, afterDelete.Status);
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "JetStream Streams" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        var afterReload = await Page.RunAndWaitForResponseAsync(() => Page.ReloadAsync(), IsStreamList);
        Assert.Equal(200, afterReload.Status);
        await Expect(Page.GetByRole(AriaRole.Button, new() { Name = "Create Stream" })).ToBeVisibleAsync();
        await Expect(streamCell).ToHaveCountAsync(0);

        var (client, handler) = await CreateAuthenticatedHttpClientAsync();
        using (client)
        using (handler)
        {
            using var detail = await client.GetAsync($"{streamsPath}/{streamName}", TestContext.Current.CancellationToken);
            Assert.Equal(System.Net.HttpStatusCode.NotFound, detail.StatusCode);
        }
    }

    [Fact]
    public async Task CanPurgeStream()
    {
        var streamName = $"E2E-PURGE-{Guid.NewGuid():N}"[..18];

        var envId = await LoginAndSetupEnvironmentAsync("/jetstream/streams");
        var streamCell = await CreateStreamAsync(streamName);
        var (client, handler) = await CreateAuthenticatedHttpClientAsync();
        using (client)
        using (handler)
        {
            using var publish = await client.PostAsJsonAsync(
                $"/api/environments/{envId}/core-nats/publish",
                new { subject = $"{streamName}.test", payload = "purge me" },
                TestContext.Current.CancellationToken);
            publish.EnsureSuccessStatusCode();
        }

        await streamCell.ClickAsync();
        var messages = Page.GetByRole(AriaRole.Main).GetByText("Messages", new() { Exact = true }).Locator("..");
        await Expect(messages).ToHaveTextAsync("Messages1");

        // Click Purge button
        await Page.GetByRole(AriaRole.Button, new() { Name = "Purge" }).ClickAsync();

        // Confirm purge in the modal
        var dialog = Page.GetByRole(AriaRole.Dialog, new() { Name = "Purge Stream", Exact = true });
        var confirmPurgeBtn = dialog.GetByRole(AriaRole.Button, new() { Name = "Purge", Exact = true });
        await Expect(confirmPurgeBtn).ToBeDisabledAsync();
        await dialog.GetByLabel($"Type {streamName} to confirm").FillAsync(streamName);
        await confirmPurgeBtn.ClickAsync();

        await Expect(messages).ToHaveTextAsync("Messages0");
        await Page.ReloadAsync();
        await Expect(messages).ToHaveTextAsync("Messages0");
    }

    [Fact]
    public async Task CanCreateConsumer()
    {
        var streamName = $"E2ECONS-{Guid.NewGuid():N}"[..16];
        var consumerName = $"e2e-consumer-{Guid.NewGuid():N}"[..20];

        await CreateAndOpenStreamAsync(streamName);

        // Click Add Consumer
        await Page.GetByRole(AriaRole.Button, new() { Name = "Add Consumer" }).ClickAsync();

        // Wait for the consumer form modal to appear
        var dialog = Page.GetByRole(AriaRole.Dialog);
        await Expect(dialog).ToBeVisibleAsync(new() { Timeout = 5_000 });

        // Fill in the consumer form inside the dialog
        await dialog.GetByLabel("Name").FillAsync(consumerName);

        // Submit and capture the API response
        var createResponseTask = Page.WaitForResponseAsync(r =>
            r.Url.Contains("/consumers") && r.Request.Method == "POST");
        await dialog.GetByRole(AriaRole.Button, new() { Name = "Create" }).ClickAsync();
        var createResponse = await createResponseTask;

        // Assert the creation was successful
        if (createResponse.Status is not (>= 200 and < 300))
        {
            var body = await createResponse.TextAsync();
            throw new Xunit.Sdk.XunitException(
                $"Consumer creation failed with status {createResponse.Status}: {body}");
        }

        // Wait for the dialog to close (successful submission)
        await Expect(dialog).ToBeHiddenAsync(new() { Timeout = 10_000 });

        // Verify consumer appears in the consumers table
        await Expect(Page.GetByText(consumerName, new PageGetByTextOptions { Exact = true }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task CanSearchStreams()
    {
        var streamPrefix = $"E2ESRCH{Guid.NewGuid():N}"[..16];
        var streamName = $"{streamPrefix}-STREAM";
        var unrelatedName = $"E2EOTHER-{Guid.NewGuid():N}"[..20];

        await LoginAndSetupEnvironmentAsync("/jetstream/streams");
        foreach (var name in new[] { streamName, unrelatedName })
        {
            await Page.GetByRole(AriaRole.Button, new() { Name = "Create Stream" }).ClickAsync();
            await Page.GetByLabel("Name").FillAsync(name);
            var subjects = Page.GetByPlaceholder("Type a subject and press Enter");
            await subjects.FillAsync($"{name}.>");
            await subjects.PressAsync("Enter");
            await Page.GetByRole(AriaRole.Button, new() { Name = "Create", Exact = true }).ClickAsync();
            await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = name, Exact = true })).ToBeVisibleAsync();
        }

        await Page.GetByPlaceholder("Search streams").FillAsync(streamPrefix);
        await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = unrelatedName, Exact = true })).ToHaveCountAsync(0);
        await Expect(Page.GetByRole(AriaRole.Cell, new() { Name = streamName, Exact = true })).ToBeVisibleAsync();
        await Expect(Page.GetByRole(AriaRole.Row)).ToHaveCountAsync(2);
    }

    [Fact]
    public async Task StreamsList_DoesNotShowInternalKvOrObjStreams()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            // Create a KV bucket (creates an internal KV_ stream)
            var kvBucketName = $"e2e-int-{Guid.NewGuid():N}"[..16];
            var kvResponse = await httpClient.PostAsync($"/api/environments/{envId}/kv/buckets",
                new StringContent($$"""{"bucketName":"{{kvBucketName}}"}""",
                    System.Text.Encoding.UTF8, "application/json"),
                ct);
            kvResponse.EnsureSuccessStatusCode();

            // Fetch the streams list via API
            var streamsResponse = await httpClient.GetAsync($"/api/environments/{envId}/jetstream/streams", ct);
            streamsResponse.EnsureSuccessStatusCode();
            var streamsBody = await streamsResponse.Content.ReadAsStringAsync(ct);

            // The internal KV_ stream should NOT appear in the list
            Assert.DoesNotContain($"KV_{kvBucketName}", streamsBody);
        }
    }

    [Fact]
    public async Task EmptyStreamDetail_DoesNotShowError()
    {
        var streamName = $"E2E-EMPTY-{Guid.NewGuid():N}"[..20];

        await CreateAndOpenStreamAsync(streamName);

        // The stream detail should load without error - verify Messages tab is visible
        await Expect(Page.GetByRole(AriaRole.Main).GetByText("Messages", new() { Exact = true })).ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Verify no error notification is shown
        var errorNotification = Page.Locator("[role=\"alert\"]").Filter(new() { HasText = "error" });
        await Expect(errorNotification).ToHaveCountAsync(0);
    }

    private async Task<ILocator> CreateStreamAsync(string streamName)
    {
        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "JetStream Streams" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
        await Page.GetByRole(AriaRole.Button, new() { Name = "Create Stream" }).ClickAsync();
        await Page.GetByLabel("Name").FillAsync(streamName);
        var subjectsInput = Page.GetByPlaceholder("Type a subject and press Enter");
        await subjectsInput.FillAsync($"{streamName}.>");
        await subjectsInput.PressAsync("Enter");
        await Page.GetByRole(AriaRole.Button, new() { Name = "Create", Exact = true }).ClickAsync();

        var streamCell = Page.GetByRole(AriaRole.Cell, new() { Name = streamName, Exact = true });
        await Expect(streamCell).ToBeVisibleAsync(new() { Timeout = 10_000 });
        return streamCell;
    }

    private async Task<(string EnvId, ILocator StreamCell)> CreateAndOpenStreamAsync(string streamName)
    {
        var envId = await LoginAndSetupEnvironmentAsync("/jetstream/streams");
        var streamCell = await CreateStreamAsync(streamName);
        await streamCell.ClickAsync();
        await Expect(Page).ToHaveURLAsync(new System.Text.RegularExpressions.Regex($".*jetstream/streams/{streamName}"),
            new() { Timeout = 10_000 });
        return (envId, streamCell);
    }
}
