using System.Net;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.Options;
using NatsManager.Web.Endpoints;
using NatsManager.Web.Hubs;
using NatsManager.Web.Middleware;
using Serilog;

namespace NatsManager.Web.Configuration;

/// <summary>
/// Composition-root extension methods for the HTTP pipeline and endpoint mapping,
/// keeping <c>Program.cs</c> focused on high-level wiring.
/// </summary>
public static class WebApplicationExtensions
{
    /// <summary>Configures the middleware pipeline. Ordering is significant. The
    /// protections that tests sometimes need to opt out of are gated by
    /// <see cref="WebSecurityOptions"/>, never by the hosting environment name.</summary>
    public static WebApplication UseNatsManagerPipeline(this WebApplication app)
    {
        var security = app.Services.GetRequiredService<IOptions<WebSecurityOptions>>().Value;

        app.UseExceptionHandler();

        if (security.KnownProxies.Length > 0)
        {
            var forwarding = new ForwardedHeadersOptions { ForwardedHeaders = ForwardedHeaders.XForwardedProto };
            forwarding.KnownIPNetworks.Clear();
            forwarding.KnownProxies.Clear();
            foreach (var address in security.KnownProxies)
            {
                forwarding.KnownProxies.Add(IPAddress.Parse(address));
            }

            // ForwardedHeadersMiddleware skips its trust check when the peer address is missing.
            app.UseWhen(context => context.Connection.RemoteIpAddress is not null,
                branch => branch.UseForwardedHeaders(forwarding));
        }

        if (!app.Environment.IsDevelopment() && security.EnableHttpsRedirection)
        {
            app.UseHttpsRedirection();
            app.UseHsts();
        }

        // Apply baseline security headers before any handler so every response
        // (including error responses) is covered.
        app.UseMiddleware<SecurityHeadersMiddleware>();

        app.UseDefaultFiles();
        // Keep compression off dynamic endpoints, including private downloads.
        app.UseWhen(context => context.GetEndpoint() is null &&
            (context.Request.Path.StartsWithSegments("/assets") || context.Request.Path == "/index.html" ||
             context.Request.Path == "/index.html.gz" || context.Request.Path == "/index.html.br"),
            branch => branch.UseFrontendCompression());
        app.UseStaticFiles();
        app.UseSerilogRequestLogging();
        app.UseCors();
        app.UseSession();
        app.UseAuthentication();
        app.UseAuthorization();

        // Enable rate limiting after authentication so that authenticated users
        // get their own partition.
        if (security.EnableRateLimiting)
        {
            app.UseRateLimiter();
        }

        if (security.EnableAntiforgery)
        {
            app.UseAntiforgery();
            app.ValidateApiAntiforgeryTokens();
        }

        app.UseMiddleware<AuditContextMiddleware>();
        app.UseMiddleware<DataFreshnessMiddleware>();

        return app;
    }

    private static void ValidateApiAntiforgeryTokens(this WebApplication app) =>
        app.Use(async (context, next) =>
        {
            var request = context.Request;
            if (request.Path.StartsWithSegments("/api")
                && !HttpMethods.IsGet(request.Method)
                && !HttpMethods.IsHead(request.Method)
                && !HttpMethods.IsOptions(request.Method)
                && !HttpMethods.IsTrace(request.Method)
                && !request.Path.Equals("/api/auth/login", StringComparison.OrdinalIgnoreCase))
            {
                var antiforgery = context.RequestServices.GetRequiredService<IAntiforgery>();
                try
                {
                    await antiforgery.ValidateRequestAsync(context);
                }
                catch (AntiforgeryValidationException)
                {
                    await Results.Problem(
                        title: "Invalid antiforgery token",
                        detail: "Unsafe API requests require a valid X-XSRF-TOKEN header.",
                        statusCode: StatusCodes.Status400BadRequest)
                        .ExecuteAsync(context);
                    return;
                }
            }

            await next(context);
        });

    /// <summary>Maps SignalR hubs and all module API endpoints.</summary>
    public static WebApplication MapApiEndpoints(this WebApplication app)
    {
        app.MapPermissionManifestEndpoints();

        app.MapHub<MonitoringHub>("/hubs/monitoring");

        app.MapEnvironmentEndpoints();
        app.MapJetStreamEndpoints();
        app.MapKvEndpoints();
        app.MapDashboardEndpoints();
        app.MapServiceEndpoints();
        app.MapObjectStoreEndpoints();
        app.MapCoreNatsEndpoints();
        app.MapAuthEndpoints();
        app.MapAccessControlEndpoints();
        app.MapAuditEndpoints();
        app.MapSearchEndpoints();
        app.MapMonitoringEndpoints();
        app.MapRelationshipMapEndpoints();

        return app;
    }
}
