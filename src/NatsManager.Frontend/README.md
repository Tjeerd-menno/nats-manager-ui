# NATS Manager frontend

Night shift is the frontend served by the NATS Manager host. It uses Effect UI for rendering and subscriptions, Weft for the theme and control recipes, and Vite for development and production bundles. The exact Weft preview packages from the prototype are included in vendor with their licenses. Inter is served locally. The initial theme is dark and the theme button keeps the user's preference across visits.

## Run locally

Start the existing Aspire AppHost for the integrated environment. For frontend development against a running backend, run `npm ci` and `npm run dev` in this directory. Vite uses the service address supplied by Aspire or defaults to `http://localhost:5062`. Keep the API, SignalR and OIDC paths on the same origin through the configured proxy.

## Operator workflows

- Select an environment in the header. The dashboard combines its summary, server observations and top five streams by message count. Traffic uses up to 120 monitoring samples. The available time span depends on the configured polling interval.
- Open a stream from the dashboard or use Consumers to find streams ordered by consumer count. Select a stream to reach its consumer list.
- Open Relationship map from the sidebar or choose View Relationships on a resource. Select a node to inspect its evidence and use Recenter to explore from there.
- Use Ctrl+K or Cmd+K for bookmark search. Publish opens the existing live message form for authorized operators.

Changes in this UI affect the selected backend environment. There is no demo mode.

## Verification

Run `npm run build`, `npm run lint` and `npm test`. The build emits the SPA in `dist` with precompressed assets. The host supplies the CSP nonce at request time.

From the repository root, run `dotnet test --project tests/NatsManager.E2E.Tests/NatsManager.E2E.Tests.csproj` with the container runtime running. The suite provisions its own Aspire test stack and database.
