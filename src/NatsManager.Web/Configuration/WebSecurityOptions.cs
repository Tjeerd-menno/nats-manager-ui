namespace NatsManager.Web.Configuration;

/// <summary>
/// Opt-out switches for the request-pipeline protections that are awkward to drive from
/// an automated test.
/// <para>
/// All three default to <see langword="true"/>, so a deployment that configures nothing runs
/// fully protected — the protections are never keyed off the hosting environment name.
/// A test that needs one disabled must say so explicitly in configuration, which keeps
/// the opt-out visible at the call site instead of implied by <c>ASPNETCORE_ENVIRONMENT</c>.
/// </para>
/// </summary>
public sealed class WebSecurityOptions
{
    public const string SectionName = "Security";
    public const string AntiforgeryHeader = "X-XSRF-TOKEN";

    /// <summary>IP addresses of immediate TLS proxies trusted to set X-Forwarded-Proto.</summary>
    public string[] KnownProxies { get; init; } = [];

    /// <summary>
    /// When enabled (the default), unsafe <c>/api</c> requests must carry a valid
    /// request token from the <c>X-XSRF-TOKEN</c> response header of <c>GET /api/auth/me</c>.
    /// </summary>
    public bool EnableAntiforgery { get; init; } = true;

    /// <summary>
    /// When enabled (the default), the rate limiter partitions and throttles requests —
    /// most importantly the login endpoint.
    /// </summary>
    public bool EnableRateLimiting { get; init; } = true;

    /// <summary>
    /// When enabled (the default outside Development), HTTP requests are redirected to
    /// HTTPS and HSTS is advertised.
    /// </summary>
    public bool EnableHttpsRedirection { get; init; } = true;
}
