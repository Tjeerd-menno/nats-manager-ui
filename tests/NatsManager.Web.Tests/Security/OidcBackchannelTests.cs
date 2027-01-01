using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using NatsManager.Web.Configuration;
using NatsManager.Web.Security;
using Shouldly;

namespace NatsManager.Web.Tests.Security;

public sealed class OidcBackchannelTests(NatsManagerWebAppFactory factory) : IClassFixture<NatsManagerWebAppFactory>
{
    // The reserved .invalid domain never resolves, so only the backchannel endpoint can answer for it.
    private const string Authority = "http://identity.invalid:7400";

    [Fact]
    public async Task OidcLogin_WithBackchannelEndpoint_ReachesProviderThereAndSendsBrowserToAuthority()
    {
        var ct = TestContext.Current.CancellationToken;
        var requestedHosts = new List<string>();
        await using var provider = await StartProviderAsync(requestedHosts, ct);
        await using var app = factory.WithWebHostBuilder(builder => builder
            .UseSetting("Oidc:Enabled", "true")
            .UseSetting("Oidc:Authority", Authority)
            .UseSetting("Oidc:ClientId", "nats-manager")
            .UseSetting("Oidc:RequireHttpsMetadata", "false")
            .UseSetting("Oidc:BackchannelEndpoint", $"127.0.0.1:{PortOf(provider)}"));
        using var client = app.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });

        using var response = await client.GetAsync("/api/auth/oidc/login", ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Redirect);
        response.Headers.Location!.GetLeftPart(UriPartial.Path).ShouldBe($"{Authority}/connect/authorize");
        requestedHosts.ShouldNotBeEmpty();
        requestedHosts.ShouldAllBe(host => host == "identity.invalid:7400");
    }

    [Fact]
    public async Task Handler_ForAnotherHost_ConnectsToThatHost()
    {
        var ct = TestContext.Current.CancellationToken;
        var requestedHosts = new List<string>();
        await using var provider = await StartProviderAsync(requestedHosts, ct);
        var other = $"127.0.0.1:{PortOf(provider)}";
        // Nothing listens on port 1, so this fails if the other host is redirected too.
        using var client = new HttpClient(OidcBackchannel.CreateHandler(new Uri(Authority), new DnsEndPoint("127.0.0.1", 1)));

        using var response = await client.GetAsync($"http://{other}/.well-known/openid-configuration", ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        requestedHosts.ShouldBe([other]);
    }

    [Theory]
    [InlineData("identity:8080", "identity", 8080)]
    [InlineData("10.0.0.5:443", "10.0.0.5", 443)]
    [InlineData("[::1]:8080", "::1", 8080)]
    public void TryParseEndpoint_WithHostAndPort_ReturnsEndpoint(string value, string host, int port)
    {
        OidcBackchannel.TryParseEndpoint(value, out var endpoint).ShouldBeTrue();
        endpoint.ShouldBe(new DnsEndPoint(host, port));
    }

    [Theory]
    [InlineData(null, true)]
    [InlineData("", true)]
    [InlineData("identity:8080", true)]
    [InlineData("identity", false)]
    [InlineData("identity:0", false)]
    [InlineData("identity:99999", false)]
    [InlineData(":8080", false)]
    [InlineData("::1", false)]
    [InlineData("http://identity:8080", false)]
    [InlineData("identity:8080/", false)]
    public void IsValid_ChecksBackchannelEndpoint(string? endpoint, bool expected) =>
        OidcOptions.IsValid(new OidcOptions
        {
            Enabled = true,
            Authority = Authority,
            ClientId = "nats-manager",
            BackchannelEndpoint = endpoint
        }).ShouldBe(expected);

    private static async Task<WebApplication> StartProviderAsync(List<string> requestedHosts, CancellationToken ct)
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        var provider = builder.Build();
        provider.MapGet("/.well-known/openid-configuration", (HttpRequest request) =>
        {
            requestedHosts.Add(request.Host.Value!);
            return Results.Json(new Dictionary<string, string>
            {
                ["issuer"] = $"{Authority}/",
                ["authorization_endpoint"] = $"{Authority}/connect/authorize",
                ["token_endpoint"] = $"{Authority}/connect/token",
                ["jwks_uri"] = $"{Authority}/.well-known/jwks"
            });
        });
        provider.MapGet("/.well-known/jwks", (HttpRequest request) =>
        {
            requestedHosts.Add(request.Host.Value!);
            return Results.Content("""{"keys":[]}""", "application/json");
        });
        await provider.StartAsync(ct);
        return provider;
    }

    private static int PortOf(WebApplication provider) =>
        new Uri(provider.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.Single()).Port;
}
