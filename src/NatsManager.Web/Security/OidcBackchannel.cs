using System.Net;
using System.Net.Sockets;
using NatsManager.Web.Configuration;

namespace NatsManager.Web.Security;

/// <summary>
/// Sends the app's own calls to the identity provider to <see cref="OidcOptions.BackchannelEndpoint"/>, for when
/// the address that browsers use does not work from the app, such as <c>localhost</c> inside a container.
/// Only the TCP connection changes: the URL, the Host header and the name that a TLS certificate must match stay
/// those of the authority.
/// </summary>
internal static class OidcBackchannel
{
    public static bool TryParseEndpoint(string value, out DnsEndPoint endpoint)
    {
        endpoint = new DnsEndPoint("localhost", 0);
        var separator = value.LastIndexOf(':');
        if (separator <= 0 || !ushort.TryParse(value.AsSpan(separator + 1), out var port) || port == 0)
        {
            return false;
        }

        var host = value[..separator];
        var hostType = Uri.CheckHostName(host);
        if (hostType == UriHostNameType.Unknown || (hostType == UriHostNameType.IPv6 && host[0] != '['))
        {
            return false;
        }

        endpoint = new DnsEndPoint(host.Trim('[', ']'), port);
        return true;
    }

    public static SocketsHttpHandler CreateHandler(Uri authority, DnsEndPoint backchannel) => new()
    {
        // Notice when the container behind the name has been replaced.
        PooledConnectionLifetime = TimeSpan.FromMinutes(2),
        ConnectCallback = async (context, cancellationToken) =>
        {
            var requested = context.DnsEndPoint;
            var isAuthority = requested.Port == authority.Port
                && string.Equals(requested.Host, authority.IdnHost, StringComparison.OrdinalIgnoreCase);

            var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
            try
            {
                await socket.ConnectAsync(isAuthority ? backchannel : requested, cancellationToken);
                return new NetworkStream(socket, ownsSocket: true);
            }
            catch
            {
                socket.Dispose();
                throw;
            }
        }
    };
}
