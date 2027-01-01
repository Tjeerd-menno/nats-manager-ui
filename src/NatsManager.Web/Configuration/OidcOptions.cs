using NatsManager.Web.Security;

namespace NatsManager.Web.Configuration;

public sealed class OidcOptions
{
    public const string SectionName = "Oidc";

    public bool Enabled { get; init; }
    public string? Authority { get; init; }

    /// <summary>
    /// Optional <c>host:port</c> where this app reaches the identity provider itself, when it cannot use the
    /// address in <see cref="Authority"/>. Browsers and token validation keep using <see cref="Authority"/>.
    /// </summary>
    public string? BackchannelEndpoint { get; init; }

    public string? ClientId { get; init; }
    public string? ClientSecret { get; init; }
    public bool RequireHttpsMetadata { get; init; } = true;
    public string CallbackPath { get; init; } = "/signin-oidc";
    public string SignedOutCallbackPath { get; init; } = "/signout-callback-oidc";
    public string? PublicOrigin { get; init; }
    public string? PostLogoutRedirectUri { get; init; }
    public List<string> AllowedRedirectOrigins { get; init; } = [];
    public List<string> Scopes { get; init; } = ["openid", "profile", "email"];
    public List<string> DefaultRoles { get; init; } = [];
    public Dictionary<string, string> RoleMappings { get; init; } = new(StringComparer.OrdinalIgnoreCase);

    public static bool IsValid(OidcOptions options) =>
        !options.Enabled || (!string.IsNullOrWhiteSpace(options.Authority)
            && Uri.TryCreate(options.Authority, UriKind.Absolute, out _)
            && !string.IsNullOrWhiteSpace(options.ClientId)
            && (string.IsNullOrWhiteSpace(options.BackchannelEndpoint)
                || OidcBackchannel.TryParseEndpoint(options.BackchannelEndpoint, out _))
            && options.Scopes.Any(scope => string.Equals(scope, "openid", StringComparison.Ordinal)));
}
