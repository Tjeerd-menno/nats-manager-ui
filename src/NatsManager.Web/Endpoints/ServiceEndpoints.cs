using NatsManager.Application.Common;
using NatsManager.Application.Modules.Services.Commands;
using NatsManager.Application.Modules.Services.Models;
using NatsManager.Application.Modules.Services.Queries;
using NatsManager.Web.Presenters;
using NatsManager.Web.Security;

namespace NatsManager.Web.Endpoints;

public static class ServiceEndpoints
{
    public static IEndpointRouteBuilder MapServiceEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/environments/{envId:guid}/services")
            .WithTags("Services")
            .RequireAuthorization(AuthorizationPolicyNames.EnvironmentReadAccess);

        group.MapGet("/", GetServices);
        var service = group.MapGroup("/{name}");
        service.MapGet("", GetServiceDetail);
        service.MapPost("/test", TestServiceRequest).RequireAuthorization(AuthorizationPolicyNames.OperatorAccess)
            .RequireHighImpactSafeguard();

        return app;
    }

    private static Task<IResult> GetServices(Guid envId, IUseCase<GetServicesQuery, IReadOnlyList<ServiceInfo>> useCase, CancellationToken cancellationToken) =>
        useCase.ExecuteToResultAsync(new GetServicesQuery(envId), cancellationToken);

    private static Task<IResult> GetServiceDetail(Guid envId, string name, IUseCase<GetServiceDetailQuery, ServiceInfo> useCase, CancellationToken cancellationToken) =>
        useCase.ExecuteToResultAsync(new GetServiceDetailQuery(envId, name), cancellationToken);

    private static async Task<IResult> TestServiceRequest(
        Guid envId,
        TestServiceRequestBody body,
        IUseCase<TestServiceRequestCommand, string> useCase,
        CancellationToken cancellationToken)
    {
        var presenter = new Presenter<string>();
        await useCase.ExecuteAsync(new TestServiceRequestCommand
        {
            EnvironmentId = envId,
            Subject = body.Subject,
            Payload = body.Payload,
        }, presenter, cancellationToken);
        return presenter.IsSuccess ? Results.Ok(new { response = presenter.Value }) : presenter.ToResult();
    }
}

public sealed record TestServiceRequestBody(string Subject, string? Payload);
