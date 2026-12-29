using Microsoft.AspNetCore.Antiforgery;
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
        var crossOriginEnabled = app.Configuration.GetAllowedCorsOrigins().Length > 0;
        var security = app.Services.GetRequiredService<IOptions<WebSecurityOptions>>().Value;

        app.UseExceptionHandler();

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
            app.UseApiAntiforgeryTokens(crossOriginEnabled);
        }

        app.UseMiddleware<AuditContextMiddleware>();
        app.UseMiddleware<DataFreshnessMiddleware>();

        return app;
    }

    private static void UseApiAntiforgeryTokens(this WebApplication app, bool crossOriginEnabled)
    {
        app.Use(async (context, next) =>
        {
            if (context.Request.Path.StartsWithSegments("/api"))
            {
                var antiforgery = context.RequestServices.GetRequiredService<IAntiforgery>();

                if (!HttpMethods.IsGet(context.Request.Method)
                    && !HttpMethods.IsHead(context.Request.Method)
                    && !HttpMethods.IsOptions(context.Request.Method)
                    && !HttpMethods.IsTrace(context.Request.Method)
                    && !context.Request.Path.Equals("/api/auth/login", StringComparison.OrdinalIgnoreCase))
                {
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
                else if (HttpMethods.IsGet(context.Request.Method))
                {
                    var tokens = antiforgery.GetAndStoreTokens(context);

                    if (!string.IsNullOrEmpty(tokens.RequestToken))
                    {
                        // Double-submit antiforgery cookie: it is intentionally readable by the SPA
                        // (HttpOnly = false) so the client can echo the value back in the X-XSRF-TOKEN
                        // header. It carries no secret/session material. Secure is enabled whenever the
                        // request is HTTPS (or cross-origin), while still allowing plain-HTTP local dev.
                        context.Response.Cookies.Append("XSRF-TOKEN", tokens.RequestToken, new CookieOptions
                        {
                            HttpOnly = false,
                            IsEssential = true,
                            SameSite = crossOriginEnabled ? SameSiteMode.None : SameSiteMode.Strict,
                            Secure = crossOriginEnabled || context.Request.IsHttps
                        });
                    }
                }
            }

            await next(context);
        });
    }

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
