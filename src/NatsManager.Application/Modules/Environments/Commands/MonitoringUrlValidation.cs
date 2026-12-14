using FluentValidation;

namespace NatsManager.Application.Modules.Environments.Commands;

/// <summary>
/// Shared validation for the optional NATS HTTP monitoring URL. Blank values mean monitoring is disabled.
/// </summary>
internal static class MonitoringUrlValidation
{
    public static IRuleBuilderOptions<T, string?> MustBeValidMonitoringUrl<T>(this IRuleBuilder<T, string?> rule)
        => rule.Must(BeBlankOrHttpUrl)
            .WithMessage("MonitoringUrl must be a valid http:// or https:// URL")
            .MaximumLength(500);

    private static bool BeBlankOrHttpUrl(string? value) =>
        string.IsNullOrWhiteSpace(value)
        || (Uri.TryCreate(value.Trim(), UriKind.Absolute, out var uri)
            && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps));
}
