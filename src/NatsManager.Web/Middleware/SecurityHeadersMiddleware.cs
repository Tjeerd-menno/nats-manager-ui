using System.Security.Cryptography;

namespace NatsManager.Web.Middleware;

/// <summary>
/// Adds baseline HTTP security response headers on every request.
/// Complements HSTS (registered separately) and the antiforgery cookie.
/// </summary>
public sealed class SecurityHeadersMiddleware(RequestDelegate next)
{
    private const string ContentSecurityPolicy =
        "default-src 'self'; " +
        "script-src 'self'; " +
        "object-src 'none'; " +
        "img-src 'self' data:; " +
        "font-src 'self' data:; " +
        "connect-src 'self'; " +
        "frame-ancestors 'none'; " +
        "base-uri 'self'; " +
        "form-action 'self'";

    public Task InvokeAsync(HttpContext context)
    {
        var headers = context.Response.Headers;

        // Disallow MIME-sniffing to prevent content-type confusion attacks.
        headers.XContentTypeOptions = "nosniff";

        // Prevent the UI from being embedded in iframes on other origins (clickjacking defence).
        headers.XFrameOptions = "DENY";

        // Limit referrer leakage to third parties.
        headers["Referrer-Policy"] = "strict-origin-when-cross-origin";

        // Deny powerful browser features we don't use.
        headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";

        if (!headers.ContainsKey("Content-Security-Policy"))
        {
            headers.ContentSecurityPolicy = ContentSecurityPolicy;
        }

        return next(context);
    }

    internal static string SetDocumentStyleNonce(HttpResponse response)
    {
        var nonce = Convert.ToBase64String(RandomNumberGenerator.GetBytes(18));
        var headers = response.Headers;
        headers.CacheControl = "no-store";
        if (headers.ContentSecurityPolicy == ContentSecurityPolicy)
        {
            headers.ContentSecurityPolicy = $"{ContentSecurityPolicy}; style-src 'self' 'nonce-{nonce}';";
        }

        return nonce;
    }
}
