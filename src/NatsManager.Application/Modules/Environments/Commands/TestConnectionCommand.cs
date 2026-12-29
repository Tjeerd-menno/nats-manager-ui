using FluentValidation;
using NatsManager.Application.Behaviors;
using NatsManager.Application.Common;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Domain.Modules.Common;

namespace NatsManager.Application.Modules.Environments.Commands;

public sealed record TestConnectionCommand : IAuditableCommand
{
    public required Guid Id { get; init; }
    internal string? ResolvedName { get; set; }

    ActionType IAuditableCommand.ActionType => ActionType.TestInvoke;
    ResourceType IAuditableCommand.ResourceType => ResourceType.Environment;
    string IAuditableCommand.ResourceId => Id.ToString();
    string IAuditableCommand.ResourceName => ResolvedName ?? Id.ToString();
    Guid? IAuditableCommand.EnvironmentId => Id;
}

public sealed record TestConnectionResult(
    bool Reachable,
    int? LatencyMs,
    string? ServerVersion,
    bool JetStreamAvailable);

public sealed class TestConnectionCommandValidator : AbstractValidator<TestConnectionCommand>
{
    public TestConnectionCommandValidator()
    {
        RuleFor(x => x.Id).NotEmpty();
    }
}

public sealed class TestConnectionCommandHandler(
    IEnvironmentRepository environmentRepository,
    INatsHealthChecker healthChecker,
    IAuditTrail auditTrail) : IUseCase<TestConnectionCommand, TestConnectionResult>
{
    public async Task ExecuteAsync(TestConnectionCommand request, IOutputPort<TestConnectionResult> outputPort, CancellationToken cancellationToken = default)
    {
        var environment = await environmentRepository.GetByIdAsync(request.Id, cancellationToken);
        if (environment is null)
        {
            outputPort.NotFound("Environment", request.Id.ToString());
            return;
        }

        request.ResolvedName = environment.Name;

        var expectedUpdatedAt = environment.UpdatedAt;
        var result = await healthChecker.CheckHealthAsync(environment, cancellationToken);

        environment.UpdateConnectionStatus(result.Reachable ? ConnectionStatus.Available : ConnectionStatus.Unavailable);
        if (!await environmentRepository.TryUpdateHealthAsync(environment, expectedUpdatedAt, cancellationToken))
        {
            // A poll can advance UpdatedAt without changing the connection we tested.
            var current = await environmentRepository.GetByIdAsync(request.Id, cancellationToken);
            if (current is null)
            {
                outputPort.NotFound("Environment", request.Id.ToString());
                return;
            }

            if (current.ServerUrl != environment.ServerUrl ||
                current.CredentialType != environment.CredentialType ||
                current.CredentialReference != environment.CredentialReference ||
                current.IsEnabled != environment.IsEnabled)
            {
                outputPort.Conflict("Connection settings changed during the test. Test the connection again.");
                return;
            }
        }

        await auditTrail.RecordAsync(request, cancellationToken);
        outputPort.Success(result);
    }
}
