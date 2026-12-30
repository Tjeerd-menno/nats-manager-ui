namespace NatsManager.Domain.Modules.Common;

public sealed class UserPreference
{
    public Guid Id { get; private set; }
    public Guid UserId { get; private set; }
    public string Key { get; private set; } = string.Empty;
    public string Value { get; private set; } = string.Empty;
    public DateTimeOffset UpdatedAt { get; private set; }

    private TimeProvider Clock { get; init; } = TimeProvider.System;

    private UserPreference() { }

    public static UserPreference Create(Guid userId, string key, string value)
        => Create(TimeProvider.System, userId, key, value);

    internal static UserPreference Create(TimeProvider clock, Guid userId, string key, string value)
    {
        if (userId == Guid.Empty)
            throw new ArgumentException("User id is required.", nameof(userId));
        ArgumentException.ThrowIfNullOrWhiteSpace(key);

        return new UserPreference
        {
            Clock = clock,
            Id = Guid.NewGuid(),
            UserId = userId,
            Key = key.Trim(),
            Value = value ?? string.Empty,
            UpdatedAt = clock.GetUtcNow()
        };
    }

    public void UpdateValue(string value)
    {
        Value = value ?? string.Empty;
        UpdatedAt = Clock.GetUtcNow();
    }
}
