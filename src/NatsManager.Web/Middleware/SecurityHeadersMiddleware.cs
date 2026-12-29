namespace NatsManager.Web.Middleware;

/// <summary>
/// Adds baseline HTTP security response headers on every request.
/// Complements HSTS (registered separately) and the antiforgery cookie.
/// </summary>
public sealed class SecurityHeadersMiddleware(RequestDelegate next)
{
    // Mantine creates style elements at runtime. Static, precompressed HTML has no
    // per-request nonce to share with those elements. Keep inline styles scoped
    // to style-src and require same-origin scripts.
    private const string ContentSecurityPolicy =
        "default-src 'self'; " +
        "script-src 'self'; " +
        "style-src 'self' 'unsafe-inline'; " +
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
}
