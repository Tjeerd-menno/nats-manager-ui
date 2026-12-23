namespace NatsManager.Web.Security;

/// <summary>
/// Marks an endpoint as protected by <see cref="HighImpactSafeguardExtensions.RequireHighImpactSafeguard"/>.
/// Tests read it to prove every mutating environment route declares the safeguard.
/// </summary>
/// <param name="RequireConfirmation">Whether the route also requires the <c>X-Confirm: true</c> header.</param>
public sealed record HighImpactSafeguardMetadata(bool RequireConfirmation);
