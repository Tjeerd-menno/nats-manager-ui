using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using NSubstitute;
using NatsManager.Web.Configuration;
using Shouldly;

namespace NatsManager.Web.Tests.Middleware;

/// <summary>
/// Covers the two request-pipeline protections that the endpoint test factory opts out of:
/// antiforgery validation on unsafe <c>/api</c> requests, and the login rate limiter.
/// These run against the real pipeline with the protection switched back on, so a
/// regression in <see cref="WebApplicationExtensions.UseNatsManagerPipeline"/> — or an
/// accidental default flip in <see cref="WebSecurityOptions"/> — fails here.
/// </summary>
public sealed class WebSecurityPipelineTests(NatsManagerWebAppFactory factory)
    : IClassFixture<NatsManagerWebAppFactory>
{
    [Fact]
    public async Task SpaNavigation_AuthorizesOnlyItsOwnStyleNonce()
    {
        using var app = WithStaticFiles(("index.html", "<html></html>"u8.ToArray()));
        using var client = app.CreateClient();
        var ct = TestContext.Current.CancellationToken;

        using var first = await client.GetAsync("/index.html", ct);
        using var second = await client.GetAsync("/dashboard", ct);
        var firstNonce = AssertStylePolicy(first);
        var secondNonce = AssertStylePolicy(second);
        firstNonce.ShouldNotBe(secondNonce);
        second.Headers.GetValues("Content-Security-Policy").Single().ShouldNotContain(firstNonce);
    }

    private static string AssertStylePolicy(HttpResponseMessage response)
    {
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var policy = response.Headers.GetValues("Content-Security-Policy").Single();
        policy.ShouldNotContain("unsafe-inline");
        policy.ShouldContain("script-src 'self';");
        response.Headers.CacheControl!.NoStore.ShouldBeTrue();
        var timing = response.Headers.GetValues("Server-Timing").Single();
        timing.ShouldStartWith("styleNonce;desc=\"");
        var nonce = timing.Split('"')[1];
        Convert.FromBase64String(nonce).Length.ShouldBeGreaterThanOrEqualTo(16);
        policy.ShouldContain($"style-src 'self' 'nonce-{nonce}';");
        return nonce;
    }

    [Fact]
    public async Task ProductionLiveness_ReturnsOnlyProcessHealthForAnonymousProbe()
    {
        using var app = factory.WithWebHostBuilder(builder => builder.UseEnvironment("Production"));
        using var client = app.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        client.DefaultRequestHeaders.Add(TestAuthHandler.AuthModeHeaderName, "anonymous");

        var ct = TestContext.Current.CancellationToken;
        using var response = await client.GetAsync("/alive", ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        response.Content.Headers.ContentType?.MediaType.ShouldBe("text/plain");
        (await response.Content.ReadAsStringAsync(ct)).ShouldBe("Healthy");
    }

    [Theory]
    [InlineData("/kv/buckets/orders/keys/app.name", HttpStatusCode.OK)]
    [InlineData("/objectstore/buckets/reports/objects/file.txt", HttpStatusCode.OK)]
    [InlineData("/objectstore/buckets/reports/objects/file.gz", HttpStatusCode.OK)]
    [InlineData("/kv/buckets/orders/keys/app.br", HttpStatusCode.OK)]
    [InlineData("/assets/missing.js", HttpStatusCode.NotFound)]
    [InlineData("/api/missing.json", HttpStatusCode.NotFound)]
    public async Task ProductionFallback_ServesDottedResourceNamesOnlyOnSpaRoutes(string path, HttpStatusCode expected)
    {
        using var app = factory.WithWebHostBuilder(builder => builder.UseEnvironment("Production"));
        using var client = app.CreateClient();
        var files = Substitute.For<IFileProvider>();
        var index = files.GetFileInfo("index.html");
        index.Exists.Returns(true);
        index.Length.Returns(3L);
        index.CreateReadStream().Returns(_ => new MemoryStream("spa"u8.ToArray()));
        app.Services.GetRequiredService<IWebHostEnvironment>().WebRootFileProvider = files;

        var ct = TestContext.Current.CancellationToken;
        using var response = await client.GetAsync(path, ct);

        response.StatusCode.ShouldBe(expected);
        if (expected == HttpStatusCode.OK)
        {
            (await response.Content.ReadAsStringAsync(ct)).ShouldBe("spa");
        }
    }

    [Theory]
    [InlineData("/assets/main.js", "gzip")]
    [InlineData("/assets/main.css", "br")]
    [InlineData("/dashboard", "br")]
    [InlineData("/kv/buckets/orders/keys/app.name", "gzip")]
    public async Task ProductionCompression_ServesNegotiatedStaticContentOverHttps(string path, string encoding)
    {
        await VerifyStaticResponseAsync(path, encoding, "/* frontend test content */");
    }

    [Theory]
    [InlineData("/assets/main.js")]
    [InlineData("/dashboard")]
    public async Task ProductionCompression_RuntimeFallbackHonorsExplicitExclusions(string path)
    {
        await VerifyStaticResponseAsync(path, "gzip", "/* runtime content */", "br;q=0, *");
    }

    [Fact]
    public async Task ProductionCompression_RuntimeValidatorsAreSpecificToTheEncoding()
    {
        const string path = "assets/main.js";
        using var app = WithStaticFiles((path, "export const message = 'hello';"u8.ToArray()));
        using var client = app.CreateClient();
        var ct = TestContext.Current.CancellationToken;
        client.DefaultRequestHeaders.Add("Accept-Encoding", "gzip");
        using var gzip = await client.GetAsync(path, ct);
        var tag = gzip.Headers.ETag.ShouldNotBeNull();

        client.DefaultRequestHeaders.IfNoneMatch.Add(tag);
        client.DefaultRequestHeaders.Remove("Accept-Encoding");
        client.DefaultRequestHeaders.Add("Accept-Encoding", "br");
        using var brotli = await client.GetAsync(path, ct);

        brotli.StatusCode.ShouldBe(HttpStatusCode.OK);
        brotli.Content.Headers.ContentEncoding.ShouldContain("br");
        brotli.Headers.ETag.ShouldNotBeNull().ShouldNotBe(tag);
        client.DefaultRequestHeaders.IfNoneMatch.Clear();
        client.DefaultRequestHeaders.IfNoneMatch.Add(brotli.Headers.ETag!);
        using var unchanged = await client.GetAsync(path, ct);
        unchanged.StatusCode.ShouldBe(HttpStatusCode.NotModified);
        unchanged.Headers.Vary.ShouldContain("Accept-Encoding");
    }

    [Fact]
    public async Task ProductionCompression_ResumingRuntimeGzipNeverReturnsIdentityBytes()
    {
        const string path = "assets/main.js";
        using var app = WithStaticFiles((path, "export const message = 'hello';"u8.ToArray()));
        using var client = app.CreateClient();
        client.DefaultRequestHeaders.Add("Accept-Encoding", "gzip");
        var ct = TestContext.Current.CancellationToken;
        using var original = await client.GetAsync(path, ct);
        original.Content.Headers.ContentEncoding.ShouldContain("gzip");
        var tag = original.Headers.ETag.ShouldNotBeNull();

        client.DefaultRequestHeaders.Range = new(8, null);
        if (!tag.IsWeak) client.DefaultRequestHeaders.IfRange = new(tag);
        using var resumed = await client.GetAsync(path, ct);

        resumed.StatusCode.ShouldBe(HttpStatusCode.OK);
        resumed.Content.Headers.ContentEncoding.ShouldContain("gzip");
        (await resumed.Content.ReadAsByteArrayAsync(ct)).ShouldBe(await original.Content.ReadAsByteArrayAsync(ct));
    }

    [Fact]
    public async Task ProductionCompression_GzipJavaScriptStaysWithinFivePercentOfOptimalSize()
    {
        var payload = string.Concat(Enumerable.Range(0, 512).Select(i =>
            $"export function render{i}(){{return state.items[{i}].name;}}"));

        var size = await VerifyStaticResponseAsync("/assets/main.js", "gzip", payload);

        using var reference = new MemoryStream();
        await using (var gzip = new GZipStream(reference, CompressionLevel.Optimal, leaveOpen: true))
        {
            await gzip.WriteAsync(Encoding.UTF8.GetBytes(payload), TestContext.Current.CancellationToken);
        }

        size.ShouldBeLessThanOrEqualTo(reference.Length * 105 / 100);
    }

    [Theory]
    [InlineData("/assets/main.js", "gzip, br;q=0.4", "gzip", "text/javascript")]
    [InlineData("/assets/main.css", "gzip, br", "br", "text/css")]
    [InlineData("/index.html", "gzip;q=0, br", "br", "text/html")]
    [InlineData("/dashboard", "br", "br", "text/html")]
    [InlineData("/kv/buckets/orders/keys/app.name", "gzip", "gzip", "text/html")]
    [InlineData("/assets/main.css", "br;q=0, gzip;q=0", null, "text/css")]
    [InlineData("/assets/main.css", "br;q=0, *", "gzip", "text/css")]
    [InlineData("/assets/main.css", "gzip;q=0.4, identity", null, "text/css")]
    [InlineData("/assets/main.css", null, null, "text/css")]
    public async Task ProductionCompression_ServesPrebuiltRepresentation(
        string path, string? acceptEncoding, string? encoding, string mediaType)
    {
        var original = Encoding.UTF8.GetBytes(new string('x', 4096));
        var gzip = Compress(original, "gzip");
        var brotli = Compress(original, "br");
        var name = path.StartsWith("/assets/", StringComparison.Ordinal) ? path.TrimStart('/') : "index.html";
        using var app = WithStaticFiles((name, original), (name + ".gz", gzip), (name + ".br", brotli));
        using var client = app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        if (acceptEncoding is not null) client.DefaultRequestHeaders.Add("Accept-Encoding", acceptEncoding);

        var ct = TestContext.Current.CancellationToken;
        using var response = await client.GetAsync(path, ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        response.Content.Headers.ContentType?.MediaType.ShouldBe(mediaType);
        response.Headers.Vary.ShouldContain("Accept-Encoding");
        response.Content.Headers.ContentEncoding.SingleOrDefault().ShouldBe(encoding);
        var expected = encoding switch { "gzip" => gzip, "br" => brotli, _ => original };
        (await response.Content.ReadAsByteArrayAsync(ct)).ShouldBe(expected);
    }

    [Theory]
    [InlineData("assets/main.js", ".gz", "gzip")]
    [InlineData("assets/main.js", ".GZ", "gzip")]
    [InlineData("assets/main.js", ".br", "br")]
    [InlineData("index.html", ".gz", "gzip")]
    [InlineData("index.html", ".GZ", "gzip")]
    [InlineData("index.html", ".br", "br")]
    public async Task ProductionCompression_SidecarsAreNotDirectlyAddressable(string path, string extension, string encoding)
    {
        var original = "export const message = 'hello';"u8.ToArray();
        using var app = WithStaticFiles((path, original), (path + extension, Compress(original, encoding)));
        using var client = app.CreateClient();

        using var response = await client.GetAsync(path + extension, TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task ProductionCompression_HeadReturnsPrebuiltHeadersWithoutTheBody()
    {
        const string path = "assets/main.js";
        var original = "export const message = 'hello';"u8.ToArray();
        var gzip = Compress(original, "gzip");
        using var app = WithStaticFiles((path, original), (path + ".gz", gzip));
        using var client = app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        using var request = new HttpRequestMessage(HttpMethod.Head, path);
        request.Headers.Add("Accept-Encoding", "gzip");
        var ct = TestContext.Current.CancellationToken;

        using var response = await client.SendAsync(request, ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        response.Content.Headers.ContentEncoding.ShouldContain("gzip");
        response.Content.Headers.ContentLength.ShouldBe(gzip.LongLength);
        (await response.Content.ReadAsByteArrayAsync(ct)).ShouldBeEmpty();
    }

    [Fact]
    public async Task ProductionCompression_RejectsRequestsForbiddingAllRepresentations()
    {
        const string path = "assets/main.js";
        var original = "export const message = 'hello';"u8.ToArray();
        using var app = WithStaticFiles((path, original), (path + ".gz", Compress(original, "gzip")));
        using var client = app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        client.DefaultRequestHeaders.Add("Accept-Encoding", "gzip;q=0, br;q=0, identity;q=0");

        using var response = await client.GetAsync(path, TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.NotAcceptable);
    }

    [Fact]
    public async Task ProductionCompression_StaticValidatorsAreSpecificToTheEncoding()
    {
        const string path = "assets/main.js";
        var original = "export const message = 'hello';"u8.ToArray();
        using var app = WithStaticFiles((path, original), (path + ".gz", Compress(original, "gzip")));
        using var client = app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        var ct = TestContext.Current.CancellationToken;
        using var identity = await client.GetAsync(path, ct);
        client.DefaultRequestHeaders.IfNoneMatch.Add(identity.Headers.ETag.ShouldNotBeNull());
        client.DefaultRequestHeaders.Add("Accept-Encoding", "gzip");

        using var gzip = await client.GetAsync(path, ct);

        gzip.StatusCode.ShouldBe(HttpStatusCode.OK);
        gzip.Content.Headers.ContentEncoding.ShouldContain("gzip");
        var tag = gzip.Headers.ETag.ShouldNotBeNull();
        tag.ShouldNotBe(identity.Headers.ETag);
        client.DefaultRequestHeaders.IfNoneMatch.Clear();
        client.DefaultRequestHeaders.IfNoneMatch.Add(tag);
        using var unchanged = await client.GetAsync(path, ct);
        unchanged.StatusCode.ShouldBe(HttpStatusCode.NotModified);
        unchanged.Headers.Vary.ShouldContain("Accept-Encoding");
    }

    private static byte[] Compress(byte[] bytes, string encoding)
    {
        // Deliberately use a different compression level to distinguish serving from recompressing.
        using var output = new MemoryStream();
        using (Stream stream = encoding == "br"
            ? new BrotliStream(output, CompressionLevel.SmallestSize, leaveOpen: true)
            : new GZipStream(output, CompressionLevel.NoCompression, leaveOpen: true))
        {
            stream.Write(bytes);
        }

        return output.ToArray();
    }

    private WebApplicationFactory<Program> WithStaticFiles(params (string Name, byte[] Bytes)[] assets)
    {
        var files = Substitute.For<IFileProvider>();
        foreach (var (name, bytes) in assets)
        {
            var file = Substitute.For<IFileInfo>();
            file.Exists.Returns(true);
            file.LastModified.Returns(DateTimeOffset.UnixEpoch);
            file.PhysicalPath.Returns((string?)null);
            file.Length.Returns((long)bytes.Length);
            file.CreateReadStream().Returns(_ => new MemoryStream(bytes));
            files.GetFileInfo(Arg.Is<string>(p => p.TrimStart('/') == name)).Returns(file);
        }

        return factory.WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Production");
            builder.ConfigureServices((context, _) => context.HostingEnvironment.WebRootFileProvider = files);
        });
    }

    private async Task<long> VerifyStaticResponseAsync(string path, string encoding, string payload, string? acceptEncoding = null)
    {
        var name = path.StartsWith("/assets/", StringComparison.Ordinal) ? path.TrimStart('/') : "index.html";
        using var app = WithStaticFiles((name, Encoding.UTF8.GetBytes(payload)));
        using var client = app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        client.DefaultRequestHeaders.Add("Accept-Encoding", acceptEncoding ?? encoding);

        var ct = TestContext.Current.CancellationToken;
        using var response = await client.GetAsync(path, ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        response.Content.Headers.ContentEncoding.ShouldContain(encoding);
        response.Headers.Vary.ShouldContain("Accept-Encoding");
        using var body = new MemoryStream(await response.Content.ReadAsByteArrayAsync(ct));
        await using Stream decoded = encoding == "br"
            ? new BrotliStream(body, CompressionMode.Decompress)
            : new GZipStream(body, CompressionMode.Decompress);
        using var reader = new StreamReader(decoded);
        (await reader.ReadToEndAsync(ct)).ShouldBe(payload);
        return body.Length;
    }

    [Theory]
    [InlineData("/api/auth/me", HttpStatusCode.OK)]
    [InlineData("/alive", HttpStatusCode.OK)]
    [InlineData("/api/missing", HttpStatusCode.NotFound)]
    [InlineData("/hubs/missing", HttpStatusCode.NotFound)]
    public async Task ProductionCompression_LeavesDynamicResponsesUnencoded(string path, HttpStatusCode expected)
    {
        using var app = factory.WithWebHostBuilder(builder => builder.UseEnvironment("Production"));
        using var client = app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        client.DefaultRequestHeaders.Add("Accept-Encoding", "gzip, br");

        using var response = await client.GetAsync(path, TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(expected);
        response.Content.Headers.ContentEncoding.ShouldBeEmpty();
    }

    [Fact]
    public void SecurityOptionDefaults_ShouldEnableEveryProtection()
    {
        // A deployment that configures nothing must run fully protected. These are opt-out
        // switches for tests, not opt-in features.
        var defaults = new WebSecurityOptions();

        defaults.EnableAntiforgery.ShouldBeTrue();
        defaults.EnableRateLimiting.ShouldBeTrue();
        defaults.EnableHttpsRedirection.ShouldBeTrue();
    }

    [Fact]
    public async Task UnsafeApiRequest_WithoutAntiforgeryToken_ShouldReturn400()
    {
        using var app = factory.WithSecurityOptions(antiforgery: true);
        using var client = app.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthHandler.AuthModeHeaderName, "authenticated");

        var response = await client.PostAsJsonAsync(
            "/api/environments",
            new { Name = "env", ServerUrl = "nats://localhost:4222", CredentialType = "None" },
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var body = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        body.ShouldContain("X-XSRF-TOKEN");
    }

    [Fact]
    public async Task CurrentUser_IssuesRequestTokenOnlyInHeaderAndKeepsCookiePrivate()
    {
        using var app = factory.WithSecurityOptions(antiforgery: true);
        using var client = app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        client.DefaultRequestHeaders.Add(TestAuthHandler.AuthModeHeaderName, "anonymous");
        var ct = TestContext.Current.CancellationToken;

        using var config = await client.GetAsync("/api/auth/config", ct);
        config.Headers.Contains("X-XSRF-TOKEN").ShouldBeFalse();
        config.Headers.Contains("Set-Cookie").ShouldBeFalse();

        using var response = await client.GetAsync("/api/auth/me", ct);
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        response.Headers.GetValues("X-XSRF-TOKEN").Single().ShouldNotBeNullOrWhiteSpace();
        response.Headers.CacheControl!.NoStore.ShouldBeTrue();
        var cookies = response.Headers.GetValues("Set-Cookie").ToList();
        cookies.ShouldNotContain(c => c.StartsWith("XSRF-TOKEN=", StringComparison.Ordinal));
        var cookie = cookies.Single(c => c.StartsWith(".AspNetCore.Antiforgery.", StringComparison.Ordinal));
        cookie.ShouldContain("httponly", Case.Insensitive);
        cookie.ShouldContain("secure", Case.Insensitive);
        cookie.ShouldContain("samesite=strict", Case.Insensitive);
    }

    [Fact]
    public async Task Logout_RequiresTheMatchingCookieAndRequestHeader()
    {
        using var app = factory.WithSecurityOptions(antiforgery: true);
        using var client = app.CreateClient();
        using var other = app.CreateClient();
        var ct = TestContext.Current.CancellationToken;
        using var me = await client.GetAsync("/api/auth/me", ct);
        using var otherMe = await other.GetAsync("/api/auth/me", ct);
        var token = me.Headers.GetValues("X-XSRF-TOKEN").Single();

        other.DefaultRequestHeaders.Add("X-XSRF-TOKEN", token);
        using var mismatch = await other.PostAsync("/api/auth/logout", null, ct);
        mismatch.StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        client.DefaultRequestHeaders.Add("X-XSRF-TOKEN", token);
        using var logout = await client.PostAsync("/api/auth/logout", null, ct);
        logout.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task OidcLogout_AcceptsTheCurrentUserTokenAsAFormField()
    {
        using var app = factory.WithSecurityOptions(antiforgery: true);
        using var client = app.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        var ct = TestContext.Current.CancellationToken;
        using var me = await client.GetAsync("/api/auth/me", ct);
        using var form = new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["__RequestVerificationToken"] = me.Headers.GetValues("X-XSRF-TOKEN").Single()
        });

        using var logout = await client.PostAsync("/api/auth/oidc/logout?returnUrl=/login", form, ct);
        logout.StatusCode.ShouldBe(HttpStatusCode.Redirect);
        logout.Headers.Location!.OriginalString.ShouldBe("/login");
    }

    [Fact]
    public async Task CurrentUser_ExposesTheRequestTokenOnlyToConfiguredCorsOrigins()
    {
        const string origin = "https://ui.example.test";
        using var app = factory.WithWebHostBuilder(builder =>
        {
            builder.UseSetting("Cors:AllowedOrigins:0", origin);
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(
                new Dictionary<string, string?> { ["Security:EnableAntiforgery"] = "true" }));
        });
        using var client = app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        var ct = TestContext.Current.CancellationToken;
        client.DefaultRequestHeaders.Add("Origin", origin);
        using var allowed = await client.GetAsync("/api/auth/me", ct);
        allowed.Headers.GetValues("Access-Control-Allow-Origin").Single().ShouldBe(origin);
        allowed.Headers.GetValues("Access-Control-Expose-Headers").ShouldContain("X-XSRF-TOKEN");
        var cookie = allowed.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith(".AspNetCore.Antiforgery.", StringComparison.Ordinal));
        cookie.ShouldContain("samesite=none", Case.Insensitive);
        cookie.ShouldContain("secure", Case.Insensitive);
        cookie.ShouldContain("httponly", Case.Insensitive);

        client.DefaultRequestHeaders.Remove("Origin");
        client.DefaultRequestHeaders.Add("Origin", "https://other.example.test");
        using var denied = await client.GetAsync("/api/auth/me", ct);
        denied.Headers.Contains("Access-Control-Allow-Origin").ShouldBeFalse();
        denied.Headers.Contains("Access-Control-Expose-Headers").ShouldBeFalse();
    }

    [Fact]
    public async Task LoginEndpoint_AfterExceedingPermitLimit_ShouldReturn429()
    {
        using var app = factory.WithSecurityOptions(rateLimiting: true);
        using var client = app.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthHandler.AuthModeHeaderName, "anonymous");
        var payload = new { Username = "unknown", Password = "wrong" };

        // The login policy permits 5 attempts per minute per client IP.
        for (var attempt = 1; attempt <= 5; attempt++)
        {
            var allowed = await client.PostAsJsonAsync(
                "/api/auth/login", payload, TestContext.Current.CancellationToken);
            allowed.StatusCode.ShouldBe(
                HttpStatusCode.Unauthorized,
                $"attempt {attempt} should still be within the permit limit");
        }

        var throttled = await client.PostAsJsonAsync(
            "/api/auth/login", payload, TestContext.Current.CancellationToken);

        throttled.StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);
    }
}

internal static class WebSecurityTestFactoryExtensions
{
    /// <summary>
    /// Re-enables the pipeline protections that <see cref="NatsManagerWebAppFactory"/>
    /// switches off, so a test can exercise the shipping configuration. HTTPS redirection
    /// stays off — the test server speaks plain HTTP.
    /// </summary>
    public static WebApplicationFactory<Program> WithSecurityOptions(
        this NatsManagerWebAppFactory factory,
        bool antiforgery = false,
        bool rateLimiting = false) =>
        factory.WithWebHostBuilder(builder =>
            builder.ConfigureAppConfiguration((_, config) =>
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    [$"{WebSecurityOptions.SectionName}:EnableAntiforgery"] =
                        antiforgery ? "true" : "false",
                    [$"{WebSecurityOptions.SectionName}:EnableRateLimiting"] =
                        rateLimiting ? "true" : "false"
                })));
}
