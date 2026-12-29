using System.Globalization;
using System.Security.Claims;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Domain.Modules.Auth;
using NatsManager.Web.Endpoints;

namespace NatsManager.Web.Security;

public static class HighImpactSafeguardExtensions
{
    private const string EnvironmentRouteParameter = "envId";
    private const string ConfirmationHeaderName = "X-Confirm";

    /// <summary>
    /// Blocks the route for non-administrators on production environments and, when
    /// <paramref name="requireConfirmation"/> is set, requires the <c>X-Confirm: true</c> header.
    /// The permission check always runs first, so a production 403 is never hidden behind a 400.
    /// </summary>
    public static RouteHandlerBuilder RequireHighImpactSafeguard(this RouteHandlerBuilder builder, bool requireConfirmation = false)
    {
        builder
            .WithMetadata(new HighImpactSafeguardMetadata(requireConfirmation))
            .AddEndpointFilter(RequireProductionAdministratorAsync);

        if (requireConfirmation)
        {
            builder.AddEndpointFilter(RequireConfirmationAsync);
        }

        return builder;
    }

    private static async ValueTask<object?> RequireProductionAdministratorAsync(
        EndpointFilterInvocationContext context,
        EndpointFilterDelegate next)
    {
        var httpContext = context.HttpContext;
        // Minimal APIs can still run filters after rejecting a missing or null JSON body.
        if (httpContext.Response.StatusCode == StatusCodes.Status400BadRequest)
            return Results.Empty;

        var environmentId = ReadEnvironmentId(httpContext);
        var environmentRepository = httpContext.RequestServices.GetRequiredService<IEnvironmentRepository>();

        var blocked = await RequireAllowedAsync(environmentId, httpContext.User, environmentRepository, httpContext.RequestAborted);
        return blocked ?? await next(context);
    }

    private static ValueTask<object?> RequireConfirmationAsync(
        EndpointFilterInvocationContext context,
        EndpointFilterDelegate next)
    {
        var confirm = context.HttpContext.Request.Headers[ConfirmationHeaderName].FirstOrDefault();
        if (!string.Equals(confirm, "true", StringComparison.OrdinalIgnoreCase))
        {
            return ValueTask.FromResult<object?>(
                ApiProblemResults.ConfirmationRequired("X-Confirm header must be 'true' for destructive operations."));
        }

        return next(context);
    }

    private static Guid ReadEnvironmentId(HttpContext httpContext)
    {
        var value = Convert.ToString(httpContext.Request.RouteValues[EnvironmentRouteParameter], CultureInfo.InvariantCulture);
        if (Guid.TryParse(value, out var environmentId))
        {
            return environmentId;
        }

        // Only reachable if the safeguard is put on a route without a {envId:guid} parameter.
        throw new InvalidOperationException(
            $"{nameof(RequireHighImpactSafeguard)} requires a '{{{EnvironmentRouteParameter}:guid}}' route parameter.");
    }

    private static async Task<IResult?> RequireAllowedAsync(
        Guid environmentId,
        ClaimsPrincipal user,
        IEnvironmentRepository environmentRepository,
        CancellationToken cancellationToken)
    {
        var environment = await environmentRepository.GetByIdAsync(environmentId, cancellationToken);
        if (environment is not { IsProduction: true })
        {
            return null;
        }

        if (user.IsInRoleForEnvironment(Role.PredefinedNames.Administrator, environmentId))
        {
            return null;
        }

        return Results.Problem(
            title: "Production safeguard blocked this action",
            detail: "High-impact actions in production environments require administrator permissions.",
            statusCode: StatusCodes.Status403Forbidden);
    }
}
