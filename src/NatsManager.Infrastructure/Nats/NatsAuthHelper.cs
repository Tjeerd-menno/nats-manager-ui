using NATS.Client.Core;
using NatsManager.Domain.Modules.Common;

namespace NatsManager.Infrastructure.Nats;

internal static class NatsAuthHelper
{
    public static NatsAuthOpts BuildAuthOpts(CredentialType credentialType, string? credential) =>
        (credentialType, credential) switch
        {
            (CredentialType.Token, not null) => new NatsAuthOpts { Token = credential },
            (CredentialType.UserPassword, not null) => BuildUserPasswordAuth(credential),
            (CredentialType.NKey, not null) => new NatsAuthOpts { NKeyFile = credential },
            (CredentialType.CredsFile, not null) => new NatsAuthOpts { CredsFile = credential },
            _ => NatsAuthOpts.Default
        };

    private static NatsAuthOpts BuildUserPasswordAuth(string credential)
    {
        var separatorIndex = credential.IndexOf(':');
        return separatorIndex < 0
            ? new NatsAuthOpts { Token = credential }
            : new NatsAuthOpts
            {
                Username = credential[..separatorIndex],
                Password = credential[(separatorIndex + 1)..]
            };
    }
}
