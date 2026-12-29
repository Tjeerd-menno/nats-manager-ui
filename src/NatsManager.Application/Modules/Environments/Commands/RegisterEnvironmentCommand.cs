using FluentValidation;
using NatsManager.Application.Behaviors;
using NatsManager.Application.Common;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Domain.Modules.Common;
using Environment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Application.Modules.Environments.Commands;

public sealed record RegisterEnvironmentCommand : IAuditableCommand
{
    public required string Name { get; init; }
    public string? Description { get; init; }
    public required string ServerUrl { get; init; }
    public CredentialType CredentialType { get; init; } = CredentialType.None;
    public string? Credential { get; init; }
    public bool IsProduction { get; init; }
    public string? MonitoringUrl { get; init; }
    public int? MonitoringPollingIntervalSeconds { get; init; }

    ActionType IAuditableCommand.ActionType => ActionType.Create;
    ResourceType IAuditableCommand.ResourceType => ResourceType.Environment;
    string IAuditableCommand.ResourceId => string.Empty;
    string IAuditableCommand.ResourceName => Name;
    Guid? IAuditableCommand.EnvironmentId => null;
}

public sealed record RegisterEnvironmentResult(Guid Id, string Name);

public sealed class RegisterEnvironmentCommandValidator : AbstractValidator<RegisterEnvironmentCommand>
{
    public RegisterEnvironmentCommandValidator()
    {
        RuleFor(x => x.Name).NotEmpty().MaximumLength(100);
        RuleFor(x => x.ServerUrl).NotEmpty().MaximumLength(2048).MustBeValidNatsServerUrl();
        RuleFor(x => x.Description).MaximumLength(500);
        RuleFor(x => x.Credential).NotEmpty()
            .When(x => x.CredentialType != CredentialType.None)
            .WithMessage("Credential is required when CredentialType is not None.");
        RuleFor(x => x.MonitoringUrl).MustBeValidMonitoringUrl();
        RuleFor(x => x.MonitoringPollingIntervalSeconds).InclusiveBetween(5, 300);
    }
}

public sealed class RegisterEnvironmentCommandHandler(
    IEnvironmentRepository environmentRepository,
    ICredentialEncryptionService encryptionService,
    INatsHealthChecker healthChecker,
    IAuditTrail auditTrail) : IUseCase<RegisterEnvironmentCommand, RegisterEnvironmentResult>
{
    public async Task ExecuteAsync(RegisterEnvironmentCommand request, IOutputPort<RegisterEnvironmentResult> outputPort, CancellationToken cancellationToken = default)
    {
        if (await environmentRepository.ExistsWithNameAsync(request.Name, cancellationToken: cancellationToken))
        {
            outputPort.Conflict($"Environment with name '{request.Name}' already exists.");
            return;
        }

        var credentialRef = encryptionService.EncryptCredential(request.CredentialType, request.Credential);

        var environment = Environment.Create(
            name: request.Name,
            serverUrl: request.ServerUrl,
            description: request.Description,
            credentialType: request.CredentialType,
            credentialReference: credentialRef,
            isProduction: request.IsProduction);

        environment.UpdateMonitoringSettings(request.MonitoringUrl, request.MonitoringPollingIntervalSeconds);

        try
        {
            var healthResult = await healthChecker.CheckHealthAsync(environment, cancellationToken);
            environment.UpdateConnectionStatus(
                healthResult.Reachable ? ConnectionStatus.Available : ConnectionStatus.Unavailable);
        }
        catch
        {
            environment.UpdateConnectionStatus(ConnectionStatus.Unavailable);
        }

        await environmentRepository.AddAsync(environment, cancellationToken);

        await auditTrail.RecordAsync(request, environment.Id.ToString(), cancellationToken);
        outputPort.Success(new RegisterEnvironmentResult(environment.Id, environment.Name));
    }
}
