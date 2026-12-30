using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.Playwright;
using NatsManager.E2E.Tests.Infrastructure;

namespace NatsManager.E2E.Tests.Tests;

/// <summary>
/// E2E tests for Core NATS server info and message publishing using a real NATS instance.
/// </summary>
public sealed class CoreNatsTests(AppHostFixture fixture) : E2ETestBase(fixture)
{
    [Fact]
    public async Task CoreNatsPage_ShowsNoEnvironmentMessage_WhenNoEnvironmentSelected()
    {
        await LoginWithoutSelectedEnvironmentAsync("/core-nats");

        await Expect(Page.GetByText("Select an environment to view NATS server info"))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task CoreNatsPage_ShowsServerInfo()
    {
        await LoginAndSetupEnvironmentAsync("/core-nats");

        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Core NATS" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        // Should show server info cards (scope to main content to avoid sidebar nav matches)
        await Expect(Page.GetByRole(AriaRole.Main).GetByText("Server")).ToBeVisibleAsync(new() { Timeout = 10_000 });
        await Expect(Page.GetByRole(AriaRole.Main).GetByText("Connections")).ToBeVisibleAsync(new() { Timeout = 10_000 });
        await Expect(Page.GetByRole(AriaRole.Main).GetByText("JetStream")).ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task CanPublishMessage()
    {
        await LoginAndSetupEnvironmentAsync("/core-nats");

        await Expect(Page.GetByRole(AriaRole.Heading, new() { Name = "Core NATS" }))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });

        await Page.GetByRole(AriaRole.Button, new() { Name = "Publish Message" }).ClickAsync();

        var dialog = Page.GetByRole(AriaRole.Dialog, new() { Name = "Publish Message" });
        await dialog.GetByLabel("Subject").FillAsync("test.e2e.subject");
        await dialog.GetByLabel("Payload", new() { Exact = true }).FillAsync("Hello from E2E tests!");
        var environment = await Page.GetByPlaceholder("Select environment").InputValueAsync();
        Assert.False(string.IsNullOrWhiteSpace(environment));
        await Expect(dialog).ToContainTextAsync($"test.e2e.subject in {environment}");

        await Page.GetByRole(AriaRole.Button, new() { Name = "Publish live message", Exact = true }).ClickAsync();

        // Should show success message
        await Expect(Page.GetByText("Message published successfully"))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task CanGetServerStatusViaApi()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var response = await httpClient.GetAsync($"/api/environments/{envId}/core-nats/status", ct);
            response.EnsureSuccessStatusCode();

            var body = await response.Content.ReadAsStringAsync(ct);
            var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;

            Assert.False(string.IsNullOrEmpty(root.GetProperty("serverId").GetString()));
            Assert.False(string.IsNullOrEmpty(root.GetProperty("version").GetString()));
            Assert.True(root.GetProperty("port").GetInt32() > 0);
            Assert.True(root.GetProperty("maxPayload").GetInt64() > 0);
        }
    }

    [Fact]
    public async Task CanPublishMessageViaApi()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var response = await httpClient.PostAsync(
                $"/api/environments/{envId}/core-nats/publish",
                new StringContent("""{"subject":"test.e2e.api","payload":"Hello from API test"}""",
                    Encoding.UTF8, "application/json"),
                ct);
            response.EnsureSuccessStatusCode();

            var body = await response.Content.ReadAsStringAsync(ct);
            var doc = JsonDocument.Parse(body);
            Assert.True(doc.RootElement.GetProperty("published").GetBoolean());
        }
    }

    [Fact]
    public async Task CanPublishMessage_WithHeadersAndReplyTo()
    {
        await LoginAndSetupEnvironmentAsync("/core-nats");

        await Page.GetByRole(AriaRole.Button, new() { Name = "Publish Message" }).ClickAsync();
        await Page.GetByPlaceholder("e.g. orders.created").FillAsync("test.e2e.headers");
        await Page.GetByText("JSON").ClickAsync();
        await Page.GetByLabel("Payload", new() { Exact = true }).FillAsync("""{"hello":"world"}""");
        await Page.GetByLabel("Reply-To (optional)").FillAsync("test.e2e.reply");
        await Page.GetByRole(AriaRole.Button, new() { Name = "Add Header" }).ClickAsync();
        await Page.GetByPlaceholder("Key", new() { Exact = true }).FillAsync("X-E2E");
        await Page.GetByPlaceholder("Value", new() { Exact = true }).FillAsync("true");

        await Page.GetByRole(AriaRole.Button, new() { Name = "Publish live message", Exact = true }).ClickAsync();

        await Expect(Page.GetByText("Message published successfully"))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task CanPublishMessage_WithJsonAndHeaders_ViaApi()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var response = await httpClient.PostAsync(
                $"/api/environments/{envId}/core-nats/publish",
                JsonContent("""
                {
                  "subject": "test.e2e.json",
                  "payload": "{\"orderId\":\"abc\"}",
                  "payloadFormat": "Json",
                  "headers": { "X-Source": "e2e" },
                  "replyTo": "test.e2e.reply"
                }
                """),
                ct);
            response.EnsureSuccessStatusCode();

            var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
            Assert.True(doc.RootElement.GetProperty("published").GetBoolean());
        }
    }

    [Fact]
    public async Task CanPublishMessage_ViaApi_WithHexBytesFormat()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var response = await httpClient.PostAsync(
                $"/api/environments/{envId}/core-nats/publish",
                JsonContent("""{"subject":"test.e2e.hex","payload":"48656c6c6f","payloadFormat":"HexBytes"}"""),
                ct);
            response.EnsureSuccessStatusCode();

            var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
            Assert.True(doc.RootElement.GetProperty("published").GetBoolean());
        }
    }

    [Fact]
    public async Task PublishWithEmptySubject_Returns400()
    {
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var response = await httpClient.PostAsync(
                $"/api/environments/{envId}/core-nats/publish",
                new StringContent("""{"subject":"","payload":"test"}""",
                    Encoding.UTF8, "application/json"),
                TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }
    }

    [Fact]
    public async Task PublishWithNullPayload_Succeeds()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var response = await httpClient.PostAsync(
                $"/api/environments/{envId}/core-nats/publish",
                new StringContent("""{"subject":"test.null.payload"}""",
                    Encoding.UTF8, "application/json"),
                ct);
            response.EnsureSuccessStatusCode();

            var body = await response.Content.ReadAsStringAsync(ct);
            var doc = JsonDocument.Parse(body);
            Assert.True(doc.RootElement.GetProperty("published").GetBoolean());
        }
    }

    [Fact]
    public async Task GetSubjectsViaApi_OmitsSubjectAfterItsSubscriberDisconnects()
    {
        // The original form of this test asserted that /subjects returned an empty array,
        // which was flaky: the NATS server legitimately reports subscriptions the manager's
        // own connection holds, and only $SYS-style internal ones are filtered out. The
        // invariant that actually matters is the transition — a subject is listed while it
        // has a subscriber and stops being listed once that subscriber goes away. Asserting
        // only the absence of a never-subscribed subject would pass against an endpoint that
        // never drops anything, so both halves are checked here.
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);
            var subject = $"test.e2e.unsubscribe.{Guid.NewGuid():N}";
            var subjectsUrl = $"/api/environments/{envId}/core-nats/subjects";

            var ct = TestContext.Current.CancellationToken;
            using var streamCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            streamCts.CancelAfter(TimeSpan.FromSeconds(15));

            using (var streamResponse = await httpClient.GetAsync(
                $"/api/environments/{envId}/core-nats/stream?subject={Uri.EscapeDataString(subject)}",
                HttpCompletionOption.ResponseHeadersRead,
                streamCts.Token))
            {
                streamResponse.EnsureSuccessStatusCode();
                // The initial SSE frame is flushed before NATS registers the subscription.
                await WaitForSubscriptionAsync(httpClient, subjectsUrl, subject, streamCts.Token);
                await streamCts.CancelAsync();
            }

            // The server tears the subscription down asynchronously, so poll to a deadline
            // rather than asserting once on a race.
            var deadline = DateTimeOffset.UtcNow + SubscriptionTeardownTimeout;
            bool stillListed;
            do
            {
                await Task.Delay(250, ct);
                stillListed = await SubjectIsListedAsync(httpClient, subjectsUrl, subject, ct);
            }
            while (stillListed && DateTimeOffset.UtcNow < deadline);

            Assert.False(
                stillListed,
                $"Subject '{subject}' was still listed {SubscriptionTeardownTimeout.TotalSeconds:0}s "
                + "after its only subscriber disconnected.");
        }
    }

    private static async Task WaitForSubscriptionAsync(
        HttpClient httpClient,
        string subjectsUrl,
        string subject,
        CancellationToken cancellationToken,
        Func<Task>? onFirstMiss = null)
    {
        while (!await SubjectIsListedAsync(httpClient, subjectsUrl, subject, cancellationToken))
        {
            if (onFirstMiss is not null)
            {
                await onFirstMiss();
                onFirstMiss = null;
            }

            await Task.Delay(250, cancellationToken);
        }
    }

    private static async Task<bool> SubjectIsListedAsync(
        HttpClient httpClient,
        string subjectsUrl,
        string subject,
        CancellationToken cancellationToken)
    {
        using var response = await httpClient.GetAsync(subjectsUrl, cancellationToken);
        response.EnsureSuccessStatusCode();
        Assert.Equal("monitoring", Assert.Single(response.Headers.GetValues("X-Subjects-Source")));

        var body = await response.Content.ReadAsStringAsync(cancellationToken);
        using var doc = JsonDocument.Parse(body);
        Assert.Equal(JsonValueKind.Array, doc.RootElement.ValueKind);

        return doc.RootElement.EnumerateArray()
            .Any(item => item.GetProperty("subject").GetString() == subject);
    }

    [Fact]
    public async Task StreamEndpoint_Returns400_ForEmptySubject()
    {
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var response = await httpClient.GetAsync($"/api/environments/{envId}/core-nats/stream",
                TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }
    }

    [Fact]
    public async Task GetClientsViaApi_ReturnsActiveNatsManagerClient()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var response = await httpClient.GetAsync($"/api/environments/{envId}/core-nats/clients", ct);
            response.EnsureSuccessStatusCode();

            var body = await response.Content.ReadAsStringAsync(ct);
            var doc = JsonDocument.Parse(body);
            Assert.Equal(JsonValueKind.Array, doc.RootElement.ValueKind);
            Assert.Contains(doc.RootElement.EnumerateArray(), client =>
                client.GetProperty("name").GetString() == $"NatsManager-{envName}");
        }
    }

    [Fact]
    public async Task StatusForNonExistentEnvironment_Returns404()
    {
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var fakeEnvId = Guid.NewGuid();

            var response = await httpClient.GetAsync($"/api/environments/{fakeEnvId}/core-nats/status",
                TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        }
    }

    [Fact]
    public async Task PublishMessage_ThenStatusStillReturnsValidInfo()
    {
        var ct = TestContext.Current.CancellationToken;
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var envName = $"e2e-{Guid.NewGuid():N}"[..16];
            var envId = await RegisterNatsEnvironmentAsync(httpClient, envName);

            var publishResponse = await httpClient.PostAsync(
                $"/api/environments/{envId}/core-nats/publish",
                new StringContent("""{"subject":"test.stats.count","payload":"counting"}""",
                    Encoding.UTF8, "application/json"),
                ct);
            publishResponse.EnsureSuccessStatusCode();

            var publishDoc = JsonDocument.Parse(await publishResponse.Content.ReadAsStringAsync(ct));
            Assert.True(publishDoc.RootElement.GetProperty("published").GetBoolean());

            // Status endpoint should still return valid server info after publish
            var statusResponse = await httpClient.GetAsync($"/api/environments/{envId}/core-nats/status", ct);
            statusResponse.EnsureSuccessStatusCode();

            var statusDoc = JsonDocument.Parse(await statusResponse.Content.ReadAsStringAsync(ct));
            Assert.False(string.IsNullOrEmpty(statusDoc.RootElement.GetProperty("serverId").GetString()));
            Assert.True(statusDoc.RootElement.GetProperty("port").GetInt32() > 0);
        }
    }

    [Fact]
    public Task CoreNatsPage_ShowsSubjectTable_WhenSubscriberActive() => SubscribeAndExpectSubjectAsync();

    private async Task SubscribeAndExpectSubjectAsync()
    {
        var envId = await LoginAndSetupEnvironmentAsync("/core-nats");
        var subject = $"test.e2e.ui.{Guid.NewGuid():N}";

        await Page.GetByLabel("Subject pattern").FillAsync(subject);
        await Page.GetByRole(AriaRole.Button, new() { Name = "Subscribe", Exact = true }).ClickAsync();

        await Expect(Page.GetByText("Connected", new() { Exact = true })).ToBeVisibleAsync();

        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            using var publish = await httpClient.PostAsync(
                $"/api/environments/{envId}/core-nats/publish",
                JsonContent($$"""{"subject":"{{subject}}","payload":"hello table"}"""),
                TestContext.Current.CancellationToken);
            publish.EnsureSuccessStatusCode();
        }

        // Discovery only polls in a visible tab. Allow two 15-second snapshots and network time.
        await Page.BringToFrontAsync();
        await Expect(ActiveSubjectRow(subject))
            .ToBeVisibleAsync(new() { Timeout = 35_000 });
    }

    [Fact]
    public async Task SubjectFilter_ReducesVisibleRows()
    {
        await SubscribeAndExpectSubjectAsync();

        await Page.GetByLabel("Filter subjects").FillAsync("does.not.match");

        await Expect(Page.GetByText("No subjects match your filter"))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task LiveViewer_ReceivesPublishedMessage()
    {
        var envId = await LoginAndSetupEnvironmentAsync("/core-nats");
        var subject = $"test.e2e.live.{Guid.NewGuid():N}";
        var pendingStream = new TaskCompletionSource<IRoute>(TaskCreationOptions.RunContinuationsAsynchronously);
        await Page.RouteAsync("**/core-nats/stream*", route => pendingStream.SetResult(route), new() { Times = 1 });

        await Page.GetByLabel("Subject pattern").FillAsync(subject);
        await Page.GetByRole(AriaRole.Button, new() { Name = "Subscribe", Exact = true }).ClickAsync();

        // Hold the real SSE request until monitoring reports a miss, forcing a slow subscription.
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        using (var ready = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken))
        {
            ready.CancelAfter(TimeSpan.FromSeconds(10));
            var stream = await pendingStream.Task.WaitAsync(ready.Token);
            await WaitForSubscriptionAsync(httpClient, $"/api/environments/{envId}/core-nats/subjects",
                subject, ready.Token, () => stream.ContinueAsync());
        }

        await Page.GetByRole(AriaRole.Button, new() { Name = "Publish Message" }).ClickAsync();
        await Page.GetByPlaceholder("e.g. orders.created").FillAsync(subject);
        await Page.GetByLabel("Payload", new() { Exact = true }).FillAsync("Hello live viewer");
        await Page.GetByRole(AriaRole.Button, new() { Name = "Publish live message", Exact = true }).ClickAsync();
        await Expect(Page.GetByText("Message published successfully"))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
        await Page.Keyboard.PressAsync("Escape");

        await Expect(LiveMessageRow(subject))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
        await Expect(LiveMessagesTable().GetByText("Hello live viewer"))
            .ToBeVisibleAsync(new() { Timeout = 10_000 });
    }

    [Fact]
    public async Task PublishToNonExistentEnvironment_Returns404()
    {
        var (httpClient, handler) = await CreateAuthenticatedHttpClientAsync();
        using (httpClient) using (handler)
        {
            var fakeEnvId = Guid.NewGuid();

            var response = await httpClient.PostAsync(
                $"/api/environments/{fakeEnvId}/core-nats/publish",
                new StringContent("""{"subject":"test","payload":"should fail"}""",
                    Encoding.UTF8, "application/json"),
                TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        }
    }

    private ILocator ActiveSubjectRow(string subject) =>
        Page.GetByRole(AriaRole.Table)
            .Filter(new() { Has = Page.GetByRole(AriaRole.Columnheader, new() { Name = "Subscriptions" }) })
            .GetByRole(AriaRole.Row)
            .Filter(new() { HasText = subject });

    private ILocator LiveMessagesTable() =>
        Page.GetByRole(AriaRole.Table)
            .Filter(new() { Has = Page.GetByRole(AriaRole.Columnheader, new() { Name = "Payload Preview" }) });

    private ILocator LiveMessageRow(string subject) =>
        LiveMessagesTable()
            .GetByRole(AriaRole.Row)
            .Filter(new() { HasText = subject });

    /// <summary>How long to wait for the server to drop a subscription after its client disconnects.</summary>
    private static readonly TimeSpan SubscriptionTeardownTimeout = TimeSpan.FromSeconds(15);

    private static StringContent JsonContent(string json) => new(json, Encoding.UTF8, "application/json");
}
