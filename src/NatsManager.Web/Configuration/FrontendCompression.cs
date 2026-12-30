using System.IO.Compression;
using System.Text;
using Microsoft.Extensions.FileProviders;
using Microsoft.Net.Http.Headers;
using NatsManager.Web.Middleware;

namespace NatsManager.Web.Configuration;

internal static class FrontendCompression
{
    internal const string IdentityEncoding = "identity";

    internal static IApplicationBuilder UseFrontendCompression(this IApplicationBuilder app, bool spaFallback = false)
    {
        var environment = app.ApplicationServices.GetRequiredService<IWebHostEnvironment>();
        return app.Use((HttpContext context, RequestDelegate next) =>
            ServeAssetAsync(context, next, environment, spaFallback));
    }

    private static Task ServeAssetAsync(HttpContext context, RequestDelegate next, IWebHostEnvironment environment, bool spaFallback)
    {
        var request = context.Request;
        if (spaFallback && (request.Path.StartsWithSegments("/api") || request.Path.StartsWithSegments("/hubs")))
        {
            return Results.NotFound().ExecuteAsync(context);
        }

        var path = spaFallback ? "index.html" : request.Path.Value!.TrimStart('/');
        var extension = Path.GetExtension(path).ToUpperInvariant();
        if (extension is ".GZ" or ".BR")
        {
            return Results.NotFound().ExecuteAsync(context);
        }

        var contentType = extension switch
        {
            ".HTML" => "text/html; charset=utf-8",
            ".JS" => "text/javascript",
            ".CSS" => "text/css",
            _ => null
        };
        if (contentType is null || !(HttpMethods.IsGet(request.Method) || HttpMethods.IsHead(request.Method)))
        {
            return next(context);
        }

        var files = environment.WebRootFileProvider;
        var original = files.GetFileInfo(path);
        return !original.Exists || original.IsDirectory
            ? next(context)
            : ServeFileAsync(context, files, original, path, contentType);
    }

    private static Task ServeFileAsync(HttpContext context, IFileProvider files, IFileInfo original,
        string path, string contentType)
    {
        context.Response.Headers.AppendCommaSeparatedValues(HeaderNames.Vary, HeaderNames.AcceptEncoding);
        var encoding = SelectEncoding(context.Request.GetTypedHeaders().AcceptEncoding);
        if (encoding is null)
        {
            return Results.StatusCode(StatusCodes.Status406NotAcceptable).ExecuteAsync(context);
        }

        // The document and its policy share a fresh nonce, so static validators and sidecars cannot be reused.
        if (path.Equals("index.html", StringComparison.OrdinalIgnoreCase))
        {
            return ServeDocumentAsync(context, original, encoding);
        }

        var file = original;
        if (encoding != IdentityEncoding)
        {
            context.Response.Headers.ContentEncoding = encoding;
            path += encoding == "br" ? ".br" : ".gz";
            file = files.GetFileInfo(path);
            if (!file.Exists || file.IsDirectory)
            {
                return CompressAsync(context, original, contentType, encoding);
            }
        }

        var tag = new EntityTagHeaderValue($"\"{encoding}-{file.LastModified.UtcTicks:x}-{file.Length:x}\"");
        return TypedResults.VirtualFile(path, contentType, lastModified: file.LastModified, entityTag: tag,
            enableRangeProcessing: true).ExecuteAsync(context);
    }

    internal static async Task ServeDocumentAsync(HttpContext context, IFileInfo original, string encoding)
    {
        var response = context.Response;
        response.ContentType = "text/html; charset=utf-8";
        var nonce = SecurityHeadersMiddleware.SetDocumentStyleNonce(response);
        if (encoding != IdentityEncoding) response.Headers.ContentEncoding = encoding;
        if (HttpMethods.IsHead(context.Request.Method)) return;

        using var reader = new StreamReader(original.CreateReadStream());
        var html = await reader.ReadToEndAsync(context.RequestAborted);
        var root = html.IndexOf("<html", StringComparison.OrdinalIgnoreCase);
        if (root >= 0) html = html.Insert(root + "<html".Length, $" nonce=\"{nonce}\"");

        if (encoding == IdentityEncoding)
        {
            await response.WriteAsync(html, context.RequestAborted);
            return;
        }

        await using var compressed = OpenCompressionStream(response.Body, encoding);
        await compressed.WriteAsync(Encoding.UTF8.GetBytes(html), context.RequestAborted);
    }

    private static Stream OpenCompressionStream(Stream output, string encoding) =>
        encoding == "br"
            ? new BrotliStream(output, CompressionLevel.Fastest, leaveOpen: true)
            : new GZipStream(output, CompressionLevel.Optimal, leaveOpen: true);

    private static Task CompressAsync(HttpContext context, IFileInfo original, string contentType, string encoding)
    {
        // Runtime output can vary byte-for-byte. Use a weak validator and stream the full representation.
        var tag = new EntityTagHeaderValue($"\"runtime-{encoding}-{original.LastModified.UtcTicks:x}-{original.Length:x}\"", isWeak: true);
        return TypedResults.Stream(async output =>
        {
            await using var input = original.CreateReadStream();
            await using var compressed = OpenCompressionStream(output, encoding);
            await input.CopyToAsync(compressed, context.RequestAborted);
        }, contentType, lastModified: original.LastModified, entityTag: tag).ExecuteAsync(context);
    }

    private static string? SelectEncoding(IList<StringWithQualityHeaderValue> accepted)
    {
        double? Quality(string name)
        {
            var match = accepted.FirstOrDefault(value => value.Value.Equals(name, StringComparison.OrdinalIgnoreCase));
            return match is null ? null : match.Quality ?? 1;
        }

        var wildcard = Quality("*");
        var br = Quality("br") ?? wildcard ?? 0;
        var gzip = Quality("gzip") ?? wildcard ?? 0;
        var identity = Quality(IdentityEncoding);
        if (br > 0 && br >= gzip && br >= (identity ?? 0)) return "br";
        var fallback = identity == 0 || (identity is null && wildcard == 0) ? null : IdentityEncoding;
        return gzip > 0 && gzip >= (identity ?? 0) ? "gzip" : fallback;
    }
}
