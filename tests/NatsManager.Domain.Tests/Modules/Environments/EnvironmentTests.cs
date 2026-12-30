using Shouldly;
using NatsManager.Domain.Modules.Common;
using Environment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Domain.Tests.Modules.Environments;

public sealed class EnvironmentTests
{
    [Fact]
    public void Create_WithValidParameters_ShouldCreateEnvironment()
    {
        var clock = new TestClock();
        var env = Environment.Create(clock, "Test Env", "nats://localhost:4222");

        env.Id.ShouldNotBe(Guid.Empty);
        env.Name.ShouldBe("Test Env");
        env.ServerUrl.ShouldBe("nats://localhost:4222");
        env.Description.ShouldBeEmpty();
        env.CredentialType.ShouldBe(CredentialType.None);
        env.CredentialReference.ShouldBeEmpty();
        env.IsEnabled.ShouldBeTrue();
        env.IsProduction.ShouldBeFalse();
        env.ConnectionStatus.ShouldBe(ConnectionStatus.Unknown);
        env.LastSuccessfulContact.ShouldBeNull();
        env.CreatedAt.ShouldBe(clock.UtcNow);
        env.UpdatedAt.ShouldBe(env.CreatedAt);
    }

    [Fact]
    public void Create_WithAllParameters_ShouldSetAllProperties()
    {
        var env = Environment.Create(
            "Production",
            "nats://prod:4222",
            description: "Prod env",
            credentialType: CredentialType.Token,
            credentialReference: "encrypted-token",
            isProduction: true);

        env.Name.ShouldBe("Production");
        env.Description.ShouldBe("Prod env");
        env.ServerUrl.ShouldBe("nats://prod:4222");
        env.CredentialType.ShouldBe(CredentialType.Token);
        env.CredentialReference.ShouldBe("encrypted-token");
        env.IsProduction.ShouldBeTrue();
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void Create_WithInvalidName_ShouldThrow(string? name)
    {
        var act = () => Environment.Create(name!, "nats://localhost:4222");

        Should.Throw<ArgumentException>(act);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void Create_WithInvalidServerUrl_ShouldThrow(string? serverUrl)
    {
        var act = () => Environment.Create("Test", serverUrl!);

        Should.Throw<ArgumentException>(act);
    }

    [Fact]
    public void Create_WithNameExceeding100Chars_ShouldThrow()
    {
        var longName = new string('a', 101);

        var act = () => Environment.Create(longName, "nats://localhost:4222");

        Should.Throw<ArgumentException>(act).Message.ShouldContain("100 characters");
    }

    [Fact]
    public void Create_ShouldTrimNameAndDescription()
    {
        var env = Environment.Create("  Trimmed  ", "  nats://localhost  ", description: "  desc  ");

        env.Name.ShouldBe("Trimmed");
        env.ServerUrl.ShouldBe("nats://localhost");
        env.Description.ShouldBe("desc");
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(1)]
    public void Update_WithValidParameters_ShouldUpdateProperties(int seconds)
    {
        var clock = new TestClock();
        var env = Environment.Create(clock, "Original", "nats://original:4222");
        clock.UtcNow = clock.UtcNow.AddSeconds(seconds);

        env.Update("Updated", "nats://updated:4222", description: "New desc", isProduction: true);

        env.Name.ShouldBe("Updated");
        env.ServerUrl.ShouldBe("nats://updated:4222");
        env.Description.ShouldBe("New desc");
        env.IsProduction.ShouldBeTrue();
        env.UpdatedAt.ShouldBe(clock.UtcNow);
    }

    [Theory]
    [InlineData("nats://other:4222", CredentialType.Token, null, ConnectionStatus.Unknown)]
    [InlineData("nats://server:4222", CredentialType.Token, "new-reference", ConnectionStatus.Unknown)]
    [InlineData("nats://server:4222", CredentialType.NKey, null, ConnectionStatus.Unknown)]
    [InlineData(" nats://server:4222 ", CredentialType.Token, null, ConnectionStatus.Available)]
    public void Update_ShouldKeepHealthOnlyForSameConnection(
        string serverUrl, CredentialType type, string? reference, ConnectionStatus expected)
    {
        var env = Environment.Create("Original", "nats://server:4222",
            credentialType: CredentialType.Token, credentialReference: "original-reference");
        env.UpdateConnectionStatus(ConnectionStatus.Available);
        var contact = env.LastSuccessfulContact;

        env.Update("Renamed", serverUrl, credentialType: type, credentialReference: reference);

        env.ConnectionStatus.ShouldBe(expected);
        env.LastSuccessfulContact.ShouldBe(expected == ConnectionStatus.Available ? contact : null);
    }

    [Fact]
    public void Update_WithInvalidName_ShouldThrow()
    {
        var env = Environment.Create("Original", "nats://localhost:4222");

        var act = () => env.Update("", "nats://localhost:4222");

        Should.Throw<ArgumentException>(act);
    }

    [Fact]
    public void Update_WithNameExceeding100Chars_ShouldThrow()
    {
        var env = Environment.Create("Original", "nats://localhost:4222");

        var act = () => env.Update(new string('x', 101), "nats://localhost:4222");

        Should.Throw<ArgumentException>(act).Message.ShouldContain("100 characters");
    }

    [Fact]
    public void Update_WithNullCredentialReference_ShouldNotChangeExisting()
    {
        var env = Environment.Create("Env", "nats://localhost:4222",
            credentialType: CredentialType.Token, credentialReference: "original-ref");

        env.Update(
            "Env",
            "nats://localhost:4222",
            credentialType: CredentialType.Token,
            credentialReference: null);

        env.CredentialReference.ShouldBe("original-ref");
    }

    [Fact]
    public void Create_WithNoneCredentialType_AndReference_ShouldThrow()
    {
        var act = () => Environment.Create(
            "Env",
            "nats://localhost:4222",
            credentialType: CredentialType.None,
            credentialReference: "leftover-token");

        Should.Throw<ArgumentException>(act).Message.ShouldContain("CredentialReference must be empty");
    }

    [Fact]
    public void Create_WithCredentialTypeButNoReference_ShouldThrow()
    {
        var act = () => Environment.Create(
            "Env",
            "nats://localhost:4222",
            credentialType: CredentialType.Token,
            credentialReference: null);

        Should.Throw<ArgumentException>(act).Message.ShouldContain("CredentialReference is required");
    }

    [Fact]
    public void Update_SwitchingToNone_ShouldClearExistingReference()
    {
        var env = Environment.Create("Env", "nats://localhost:4222",
            credentialType: CredentialType.Token, credentialReference: "old-token");

        env.Update(
            "Env",
            "nats://localhost:4222",
            credentialType: CredentialType.None,
            credentialReference: null);

        env.CredentialType.ShouldBe(CredentialType.None);
        env.CredentialReference.ShouldBeEmpty();
    }

    [Fact]
    public void Update_SwitchingToCredentialTypeWithoutReference_ShouldThrow()
    {
        // Environment starts with no credentials, user tries to switch to Token auth
        // but doesn't provide one — must be rejected so we never have a half-configured env.
        var env = Environment.Create("Env", "nats://localhost:4222");

        var act = () => env.Update(
            "Env",
            "nats://localhost:4222",
            credentialType: CredentialType.Token,
            credentialReference: null);

        Should.Throw<ArgumentException>(act).Message.ShouldContain("CredentialReference is required");
    }

    [Fact]
    public void UpdateConnectionStatus_ToAvailable_ShouldSetLastSuccessfulContact()
    {
        var clock = new TestClock();
        var env = Environment.Create(clock, "Test", "nats://localhost:4222");
        env.LastSuccessfulContact.ShouldBeNull();

        clock.UtcNow = clock.UtcNow.AddSeconds(-1);
        env.UpdateConnectionStatus(ConnectionStatus.Available);

        env.ConnectionStatus.ShouldBe(ConnectionStatus.Available);
        env.LastSuccessfulContact.ShouldNotBeNull();
        env.LastSuccessfulContact!.Value.ShouldBe(clock.UtcNow);
        env.UpdatedAt.ShouldBe(clock.UtcNow);
    }

    [Fact]
    public void UpdateConnectionStatus_ToUnavailable_ShouldNotSetLastSuccessfulContact()
    {
        var env = Environment.Create("Test", "nats://localhost:4222");

        env.UpdateConnectionStatus(ConnectionStatus.Unavailable);

        env.ConnectionStatus.ShouldBe(ConnectionStatus.Unavailable);
        env.LastSuccessfulContact.ShouldBeNull();
    }

    [Fact]
    public void Enable_ShouldSetEnabledAndResetConnectionStatus()
    {
        var env = Environment.Create("Test", "nats://localhost:4222");
        env.Disable();
        env.UpdateConnectionStatus(ConnectionStatus.Unavailable);

        env.Enable();

        env.IsEnabled.ShouldBeTrue();
        env.ConnectionStatus.ShouldBe(ConnectionStatus.Unknown);
    }

    [Fact]
    public void Disable_ShouldSetDisabled()
    {
        var env = Environment.Create("Test", "nats://localhost:4222");

        env.Disable();

        env.IsEnabled.ShouldBeFalse();
    }

    [Fact]
    public void UpdateMonitoringSettings_WithWhitespaceUrl_ShouldClearMonitoringUrl()
    {
        var env = Environment.Create("Test", "nats://localhost:4222");
        env.UpdateMonitoringSettings(" http://localhost:8222 ", 30);

        env.UpdateMonitoringSettings("   ", null);

        env.MonitoringUrl.ShouldBeNull();
        env.MonitoringPollingIntervalSeconds.ShouldBeNull();
    }

    [Fact]
    public void UpdateMonitoringSettings_WithValidUrl_ShouldTrimMonitoringUrl()
    {
        var env = Environment.Create("Test", "nats://localhost:4222");

        env.UpdateMonitoringSettings(" http://localhost:8222 ", 30);

        env.MonitoringUrl.ShouldBe("http://localhost:8222");
        env.MonitoringPollingIntervalSeconds.ShouldBe(30);
    }
}
