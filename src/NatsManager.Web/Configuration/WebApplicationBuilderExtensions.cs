using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Microsoft.Extensions.Options;
using NatsManager.Application.Behaviors;
using NatsManager.Application.Common;
using NatsManager.Application.Modules.Audit.Ports;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Application.Modules.Monitoring;
using NatsManager.Application.Modules.Monitoring.Ports;
using NatsManager.Application.Modules.Monitoring.Ports.ClusterObservability;
using NatsManager.Application.Modules.Permissions.Services;
using NatsManager.Application.Modules.Relationships.Ports;
using NatsManager.Domain.Modules.Auth;
using NatsManager.Infrastructure.Auth;
using NatsManager.Infrastructure.Configuration;
using NatsManager.Infrastructure.Monitoring;
using NatsManager.Infrastructure.Monitoring.ClusterObservability;
using NatsManager.Infrastructure.Nats;
using NatsManager.Infrastructure.Nats.ClusterObservability;
using NatsManager.Infrastructure.Persistence;
using NatsManager.Infrastructure.Relationships;
using NatsManager.Infrastructure.Relationships.Sources;
using NatsManager.Web.BackgroundServices;
using NatsManager.Web.Hubs;
using NatsManager.Web.Middleware;
using NatsManager.Web.Security;
using FluentValidation;

namespace NatsManager.Web.Configuration;

/// <summary>
/// Composition-root extension methods that group the application's service
/// registrations into cohesive units, keeping <c>Program.cs</c> readable.
/// </summary>
public static class WebApplicationBuilderExtensions
{
    public static string[] GetAllowedCorsOrigins(this IConfiguration configuration) =>
        configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];

    /// <summary>Registers persistence, application use cases, infrastructure adapters,
    /// monitoring, relationships, permissions, web security and hosting services.</summary>
    public static WebApplicationBuilder AddNatsManagerServices(this WebApplicationBuilder builder)
    {
        builder.Services
            .AddNatsManagerPersistence(builder.Configuration)
            .AddApplicationLayer()
            .AddInfrastructureAdapters(builder.Configuration)
            .AddMonitoringServices(builder.Configuration)
            .AddRelationshipServices()
            .AddPermissionServices(builder.Configuration)
            .AddCredentialEncryption(builder.Configuration)
            .AddWebSecurity(builder.Configuration)
            .AddWebHosting(builder.Configuration);

        return builder;
    }

    private static IServiceCollection AddApplicationLayer(this IServiceCollection services)
    {
        // Use cases + FluentValidation
        var applicationAssembly = typeof(PaginatedQuery).Assembly;
        services.AddUseCases(applicationAssembly);
        services.AddValidatorsFromAssembly(applicationAssembly);
        return services;
    }

    private static IServiceCollection AddInfrastructureAdapters(this IServiceCollection services, ConfigurationManager configuration)
    {
        services.AddSingleton<IEnvironmentConnectionResolver, EnvironmentConnectionResolver>();
        services.AddSingleton<INatsConnectionFactory, NatsConnectionFactory>();
        services.AddScoped<IAuditEventRepository, AuditEventRepository>();
        services.AddSingleton<NatsManager.Application.Modules.Auth.Ports.IPasswordHasher, PasswordHasher>();
        services.AddScoped<DatabaseInitializer>();
        services.AddScoped<HttpAuditContext>();
        services.AddScoped<IAuditContext>(sp => sp.GetRequiredService<HttpAuditContext>());
        services.AddScoped<IEnvironmentRepository, EnvironmentRepository>();
        services.AddScoped<NatsManager.Application.Modules.Auth.Ports.IUserRepository, UserRepository>();
        services.AddScoped<NatsManager.Application.Modules.Search.Ports.IBookmarkRepository, BookmarkRepository>();
        services.AddScoped<NatsManager.Application.Modules.Search.Ports.IUserPreferenceRepository, UserPreferenceRepository>();
        services.AddSingleton<INatsHealthChecker, NatsHealthChecker>();
        services.AddSingleton<NatsManager.Application.Modules.JetStream.Ports.IJetStreamAdapter, JetStreamReadAdapter>();
        services.AddSingleton<NatsManager.Application.Modules.JetStream.Ports.IJetStreamWriteAdapter, JetStreamWriteAdapter>();
        services.AddSingleton<NatsManager.Application.Modules.KeyValue.Ports.IKvStoreAdapter, KvStoreAdapter>();
        services.AddSingleton<NatsManager.Application.Modules.Services.Ports.IServiceDiscoveryAdapter, ServiceDiscoveryAdapter>();
        services.AddSingleton<NatsManager.Application.Modules.ObjectStore.Ports.IObjectStoreAdapter, ObjectStoreAdapter>();
        services.AddSingleton<NatsManager.Application.Modules.CoreNats.Ports.ICoreNatsAdapter, CoreNatsAdapter>();

        services.AddOptions<CoreNatsMonitoringOptions>()
            .Bind(configuration.GetSection(CoreNatsMonitoringOptions.SectionName))
            .Validate(CoreNatsMonitoringOptions.IsValid, "CoreNats monitoring options are invalid. DefaultPort must be 1-65535, HttpTimeout must be between 0 and 60 seconds, and BaseUrl (when set) must be an absolute URL.")
            .ValidateOnStart();
        services.AddHttpClient(nameof(CoreNatsAdapter))
            .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler
            {
                AllowAutoRedirect = false,
                UseCookies = false
            });

        services.AddOptions<BootstrapAdminOptions>()
            .Bind(configuration.GetSection(BootstrapAdminOptions.SectionName))
            .Validate(BootstrapAdminOptions.IsValid, "BootstrapAdmin options are invalid. DisplayName must not be blank and Password (when set) must be at least 8 characters.")
            .ValidateOnStart();

        return services;
    }

    private static IServiceCollection AddMonitoringServices(this IServiceCollection services, ConfigurationManager configuration)
    {
        services.AddOptions<MonitoringOptions>()
            .Bind(configuration.GetSection(MonitoringOptions.SectionName))
            .Validate(MonitoringOptions.IsValid, "Monitoring options are invalid. DefaultPollingIntervalSeconds must be 5-300, MaxSnapshotsPerEnvironment must be 1-10000, and HttpTimeoutSeconds must be 1-60.")
            .ValidateOnStart();

        services.AddHttpClient("NatsMonitoring", (sp, client) =>
        {
            var opts = sp.GetRequiredService<IOptions<MonitoringOptions>>().Value;
            client.Timeout = TimeSpan.FromSeconds(opts.HttpTimeoutSeconds);
            client.DefaultRequestVersion = System.Net.HttpVersion.Version11;
        });

        services.AddHttpClient("NatsClusterMonitoring", (sp, client) =>
        {
            var opts = sp.GetRequiredService<IOptions<MonitoringOptions>>().Value;
            client.Timeout = TimeSpan.FromSeconds(opts.ClusterEndpointTimeoutSeconds);
            client.DefaultRequestVersion = System.Net.HttpVersion.Version11;
        });

        services.AddSignalR();
        services.AddSingleton<IMonitoringAdapter, NatsMonitoringHttpAdapter>();
        services.AddSingleton<IMonitoringMetricsStore, MonitoringMetricsStore>();
        services.AddSingleton<NatsManager.Application.Modules.Environments.Ports.IEnvironmentScopedStore>(
            sp => (NatsManager.Application.Modules.Environments.Ports.IEnvironmentScopedStore)sp.GetRequiredService<IMonitoringMetricsStore>());

        // Cluster Observability
        services.AddScoped<IClusterMonitoringAdapter, NatsClusterMonitoringHttpAdapter>();
        services.AddSingleton<IClusterObservationStore, ClusterObservationStore>();
        services.AddSingleton<NatsManager.Application.Modules.Environments.Ports.IEnvironmentScopedStore>(
            sp => (NatsManager.Application.Modules.Environments.Ports.IEnvironmentScopedStore)sp.GetRequiredService<IClusterObservationStore>());

        return services;
    }

    private static IServiceCollection AddRelationshipServices(this IServiceCollection services)
    {
        services.AddSingleton<IRelationshipSource, JetStreamRelationshipSource>();
        services.AddSingleton<IRelationshipSource, KeyValueRelationshipSource>();
        services.AddSingleton<IRelationshipSource, ObjectStoreRelationshipSource>();
        services.AddSingleton<IRelationshipSource, ServicesRelationshipSource>();
        services.AddSingleton<IRelationshipSource, CoreNatsRelationshipSource>();
        services.AddSingleton<IRelationshipSource, MonitoringRelationshipSource>();
        services.AddSingleton<IFocalResourceResolver, FocalResourceResolver>();
        services.AddSingleton<RelationshipProjectionService>();
        services.AddScoped<GetRelationshipMapQueryHandler>();
        services.AddScoped<GetRelationshipNodeQueryHandler>();
        return services;
    }

    private static IServiceCollection AddPermissionServices(this IServiceCollection services, ConfigurationManager configuration)
    {
        services.AddOptions<PermissionManifestOptions>()
            .Bind(configuration.GetSection(PermissionManifestOptions.SectionName))
            .Validate(PermissionManifestOptions.IsValid, "PermissionManifest options are invalid. ExposureMode must be Public or Restricted, ApplicationId and ApplicationName are required, and RestrictedAccessKeyHash must be a SHA-256 hash when restricted.")
            .ValidateOnStart();

        services.AddSingleton<IPermissionManifestValidator, PermissionManifestValidator>();
        services.AddSingleton<IPermissionManifestRegistry>(_ => PermissionManifestRegistry.CreateDefault());
        services.AddSingleton<IPermissionManifestPublisher, PermissionManifestPublisher>();
        return services;
    }

    private static IServiceCollection AddCredentialEncryption(this IServiceCollection services, ConfigurationManager configuration)
    {
        services.AddSingleton<ICredentialEncryptionService>(_ =>
        {
            var encryptionKey = configuration["Encryption:Key"];
            if (string.IsNullOrWhiteSpace(encryptionKey))
            {
                throw new InvalidOperationException(
                    "Encryption:Key must be configured as a base64-encoded 32-byte key.");
            }

            try
            {
                return new CredentialEncryptionService(Convert.FromBase64String(encryptionKey));
            }
            catch (Exception ex) when (ex is FormatException or ArgumentException)
            {
                throw new InvalidOperationException(
                    "Encryption:Key must be a valid base64-encoded 32-byte key.",
                    ex);
            }
        });
        return services;
    }

    private static IServiceCollection AddWebSecurity(this IServiceCollection services, ConfigurationManager configuration)
    {
        var allowedOrigins = configuration.GetAllowedCorsOrigins();
        var crossOriginEnabled = allowedOrigins.Length > 0;

        // Pipeline protection switches. These default to enabled; see WebSecurityOptions.
        services.Configure<WebSecurityOptions>(configuration.GetSection(WebSecurityOptions.SectionName));

        // Session — sliding 30-minute idle window. Abandoned browser tabs or stolen session
        // cookies are invalidated far sooner than the previous 8-hour window.
        services.AddDistributedMemoryCache();
        services.AddSession(options =>
        {
            options.IdleTimeout = TimeSpan.FromMinutes(30);
            options.Cookie.HttpOnly = true;
            options.Cookie.IsEssential = true;
            // When CORS cross-origin access is enabled the cookie must be SameSite=None
            // so browsers will send it on cross-site requests. Secure is required by the
            // SameSite=None specification.
            options.Cookie.SecurePolicy = crossOriginEnabled
                ? CookieSecurePolicy.Always
                : CookieSecurePolicy.SameAsRequest;
            options.Cookie.SameSite = crossOriginEnabled
                ? SameSiteMode.None
                : SameSiteMode.Strict;
        });
        services.AddAntiforgery(options =>
        {
            options.HeaderName = WebSecurityOptions.AntiforgeryHeader;
            options.Cookie.HttpOnly = true;
            options.Cookie.SecurePolicy = crossOriginEnabled ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;
            options.Cookie.SameSite = crossOriginEnabled ? SameSiteMode.None : SameSiteMode.Strict;
        });
        services.AddHttpContextAccessor();
        services.AddSingleton<Microsoft.AspNetCore.Authorization.IAuthorizationHandler, EnvironmentScopedRoleAuthorizationHandler>();
        services.AddOptions<OidcOptions>()
            .Bind(configuration.GetSection(OidcOptions.SectionName))
            .Validate(OidcOptions.IsValid, "Oidc options are invalid. Enabled OIDC requires an absolute Authority, a ClientId, and the openid scope. BackchannelEndpoint, when set, must be host:port.")
            .ValidateOnStart();

        var oidcOptions = configuration.GetSection(OidcOptions.SectionName).Get<OidcOptions>() ?? new OidcOptions();

        services.AddSessionAuthentication(crossOriginEnabled, oidcOptions);
        services.AddAuthorizationBuilder()
            .AddPolicy(AuthorizationPolicyNames.AdminOnly, policy =>
                policy.RequireAuthenticatedUser()
                    .RequireRole(Role.PredefinedNames.Administrator))
            .AddPolicy(AuthorizationPolicyNames.AuditRead, policy =>
                policy.RequireAuthenticatedUser()
                    .RequireRole(Role.PredefinedNames.Administrator, Role.PredefinedNames.Auditor))
            .AddPolicy(AuthorizationPolicyNames.OperatorAccess, policy =>
                policy.RequireAuthenticatedUser()
                    .AddRequirements(new EnvironmentScopedRoleRequirement(EnvironmentAccess.OperatorRoles)))
            .AddPolicy(AuthorizationPolicyNames.EnvironmentReadAccess, policy =>
                policy.RequireAuthenticatedUser()
                    .AddRequirements(new EnvironmentScopedRoleRequirement(EnvironmentAccess.ReadRoles)));

        // CORS — opt-in. With no allowed origins configured the middleware is a no-op
        // for cross-origin requests (deny-by-default).
        services.AddCors(options =>
        {
            options.AddDefaultPolicy(policy =>
            {
                if (allowedOrigins.Length == 0)
                {
                    return;
                }

                policy
                    .WithOrigins(allowedOrigins)
                    .WithExposedHeaders(WebSecurityOptions.AntiforgeryHeader)
                    .AllowAnyHeader()
                    .AllowAnyMethod()
                    .AllowCredentials();
            });
        });

        services.AddRateLimiterPolicies();

        return services;
    }

    private static void AddSessionAuthentication(this IServiceCollection services, bool crossOriginEnabled, OidcOptions oidcOptions)
    {
        var authenticationBuilder = services.AddAuthentication(options =>
        {
            options.DefaultAuthenticateScheme = NatsManagerAuthenticationSchemes.Composite;
            options.DefaultChallengeScheme = SessionAuthHandler.SchemeName;
        });
        authenticationBuilder.AddPolicyScheme(
            NatsManagerAuthenticationSchemes.Composite,
            "NATS Manager session or OpenID Connect cookie",
            options =>
            {
                options.ForwardDefaultSelector = context =>
                {
                    return !string.IsNullOrWhiteSpace(context.Session.GetString("UserId"))
                        ? SessionAuthHandler.SchemeName
                        : NatsManagerAuthenticationSchemes.OidcCookie;
                };
            });
        authenticationBuilder.AddScheme<Microsoft.AspNetCore.Authentication.AuthenticationSchemeOptions, SessionAuthHandler>(SessionAuthHandler.SchemeName, null);
        authenticationBuilder.AddCookie(NatsManagerAuthenticationSchemes.OidcCookie, options =>
        {
            options.Cookie.Name = NatsManagerAuthenticationSchemes.OidcCookieName;
            options.Cookie.HttpOnly = true;
            options.Cookie.IsEssential = true;
            options.Cookie.SameSite = crossOriginEnabled ? SameSiteMode.None : SameSiteMode.Lax;
            options.Cookie.SecurePolicy = crossOriginEnabled
                ? CookieSecurePolicy.Always
                : CookieSecurePolicy.SameAsRequest;
            options.ExpireTimeSpan = TimeSpan.FromMinutes(30);
            options.SlidingExpiration = true;
        });

        if (oidcOptions.Enabled)
        {
            authenticationBuilder.AddOpenIdConnect(OpenIdConnectDefaults.AuthenticationScheme,
                options => ConfigureOpenIdConnect(options, oidcOptions));
        }
    }

    private static void ConfigureOpenIdConnect(OpenIdConnectOptions options, OidcOptions oidcOptions)
    {
        options.SignInScheme = NatsManagerAuthenticationSchemes.OidcCookie;
        options.Authority = oidcOptions.Authority;
        options.ClientId = oidcOptions.ClientId;
        if (!string.IsNullOrWhiteSpace(oidcOptions.ClientSecret))
        {
            options.ClientSecret = oidcOptions.ClientSecret;
        }

        if (!string.IsNullOrWhiteSpace(oidcOptions.BackchannelEndpoint)
            && Uri.TryCreate(oidcOptions.Authority, UriKind.Absolute, out var authority)
            && OidcBackchannel.TryParseEndpoint(oidcOptions.BackchannelEndpoint, out var backchannel))
        {
            options.BackchannelHttpHandler = OidcBackchannel.CreateHandler(authority, backchannel);
        }

        options.ResponseType = OpenIdConnectResponseType.Code;
        options.UsePkce = true;
        options.SaveTokens = true;
        options.GetClaimsFromUserInfoEndpoint = true;
        options.RequireHttpsMetadata = oidcOptions.RequireHttpsMetadata;
        options.CallbackPath = oidcOptions.CallbackPath;
        options.SignedOutCallbackPath = oidcOptions.SignedOutCallbackPath;
        options.MapInboundClaims = false;
        options.TokenValidationParameters = new TokenValidationParameters
        {
            NameClaimType = ClaimTypes.Name,
            RoleClaimType = ClaimTypes.Role
        };

        options.Scope.Clear();
        foreach (var scope in oidcOptions.Scopes)
        {
            options.Scope.Add(scope);
        }

        options.ClaimActions.MapUniqueJsonKey("preferred_username", "preferred_username");
        options.ClaimActions.MapUniqueJsonKey("email", "email");
        options.ClaimActions.MapJsonKey("role", "role");
        options.ClaimActions.MapJsonKey("roles", "roles");

        options.Events.OnRedirectToIdentityProvider = context =>
        {
            if (!string.IsNullOrWhiteSpace(oidcOptions.PublicOrigin))
            {
                context.ProtocolMessage.RedirectUri =
                    $"{oidcOptions.PublicOrigin.TrimEnd('/')}{oidcOptions.CallbackPath}";
            }

            return Task.CompletedTask;
        };
        options.Events.OnRedirectToIdentityProviderForSignOut = context =>
        {
            if (!string.IsNullOrWhiteSpace(oidcOptions.PublicOrigin))
            {
                context.ProtocolMessage.PostLogoutRedirectUri =
                    $"{oidcOptions.PublicOrigin.TrimEnd('/')}{oidcOptions.SignedOutCallbackPath}";
            }
            else if (!string.IsNullOrWhiteSpace(oidcOptions.PostLogoutRedirectUri))
            {
                context.ProtocolMessage.PostLogoutRedirectUri = oidcOptions.PostLogoutRedirectUri;
            }

            return Task.CompletedTask;
        };
        options.Events.OnTicketReceived = context =>
        {
            if (context.Principal is not null)
            {
                OidcClaimsAugmentor.Apply(context.Principal, oidcOptions);
            }

            return Task.CompletedTask;
        };
    }

    private static void AddRateLimiterPolicies(this IServiceCollection services) =>
        // Rate limiting — protects authentication and other sensitive endpoints from
        // brute-force and abusive traffic. Keyed by authenticated user when available,
        // otherwise by remote IP.
        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

            // Strict limiter for the login endpoint: 5 attempts per minute per client IP.
            // NOTE: Partitions by the socket-level remote IP. If the app is deployed behind
            // a reverse proxy, configure `ForwardedHeadersOptions` (with a trusted
            // `KnownProxies`/`KnownNetworks` set) so that `RemoteIpAddress` reflects the
            // real client; otherwise all traffic will share a single partition keyed on the
            // proxy's IP, effectively disabling the limiter.
            options.AddPolicy(RateLimitPolicyNames.Login, httpContext =>
                RateLimitPartition.GetFixedWindowLimiter(
                    partitionKey: httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                    factory: _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = 5,
                        Window = TimeSpan.FromMinutes(1),
                        QueueLimit = 0,
                        QueueProcessingOrder = QueueProcessingOrder.OldestFirst
                    }));

            // Global fallback: generous per-client sliding window to limit abusive clients
            // without interfering with normal interactive use.
            options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(httpContext =>
            {
                var partitionKey = httpContext.User.Identity?.IsAuthenticated == true
                    ? $"user:{httpContext.User.Identity.Name}"
                    : $"ip:{httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown"}";

                return RateLimitPartition.GetSlidingWindowLimiter(
                    partitionKey: partitionKey,
                    factory: _ => new SlidingWindowRateLimiterOptions
                    {
                        PermitLimit = 300,
                        Window = TimeSpan.FromMinutes(1),
                        SegmentsPerWindow = 6,
                        QueueLimit = 0,
                        QueueProcessingOrder = QueueProcessingOrder.OldestFirst
                    });
            });
        });

    private static void AddWebHosting(this IServiceCollection services, ConfigurationManager configuration)
    {
        services.AddOptions<ObjectStoreUploadOptions>()
            .Bind(configuration.GetSection(ObjectStoreUploadOptions.SectionName))
            .Validate(ObjectStoreUploadOptions.IsValid, "ObjectStore options are invalid. MaxUploadBytes and MaxDownloadBytes must be between 1 and 2147483647.")
            .ValidateOnStart();

        services.AddExceptionHandler<GlobalExceptionHandler>();
        services.AddProblemDetails();

        services.ConfigureHttpJsonOptions(options =>
        {
            options.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
        });

        services.AddHostedService<EnvironmentHealthPoller>();
        services.AddHostedService<MonitoringPoller>();
        services.AddHostedService<ClusterObservationPoller>();
    }
}
