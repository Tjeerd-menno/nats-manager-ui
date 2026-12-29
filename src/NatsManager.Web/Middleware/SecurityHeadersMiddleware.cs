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
            context.Response.OnStarting(AddDocumentStyleNonce, context.Response);
        }

        return next(context);
    }

    private static Task AddDocumentStyleNonce(object state)
    {
        var response = (HttpResponse)state;
        var headers = response.Headers;
        if (response.ContentType?.StartsWith("text/html", StringComparison.OrdinalIgnoreCase) == true
            && headers.ContentSecurityPolicy == ContentSecurityPolicy)
        {
            // Navigation timing exposes this response's nonce without rewriting precompressed HTML.
            var nonce = Convert.ToBase64String(RandomNumberGenerator.GetBytes(18));
            headers.ContentSecurityPolicy = $"{ContentSecurityPolicy}; style-src 'self' 'nonce-{nonce}';";
            headers.Append("Server-Timing", $"styleNonce;desc=\"{nonce}\"");
            headers.CacheControl = "no-store";
        }

        return Task.CompletedTask;
    }
}
