# NATS Admin UI

A unified, open-source web application for inspecting and administering [NATS](https://nats.io) environments — Core NATS, JetStream, Key-Value Store, Object Store, and NATS Services — through a single pane of glass.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![.NET 10](https://img.shields.io/badge/.NET-10-512BD4?logo=dotnet)](https://dotnet.microsoft.com/)
[![Aspire 13.2](https://img.shields.io/badge/Aspire-13.2-512BD4?logo=dotnet)](https://aspire.dev/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript)](https://www.typescriptlang.org/)

> [!WARNING]
> **Alpha — active development.** NATS Admin UI is in early-stage development and is **not yet production-ready**. APIs, data models, and UI may change without notice between releases. Expect bugs and incomplete features. Feedback and contributions are very welcome!

---

## Overview

NATS Admin UI gives operators, platform engineers, and developers a consistent way to observe and manage every NATS capability area without juggling CLI tools or writing ad-hoc scripts. It is designed around three principles:

- **Clarity** — always show which environment is selected, whether data is live or stale, and which actions are destructive.
- **Safety** — destructive operations require explicit confirmation, are scoped by role, and are recorded in an audit log.
- **Consistency** — the same navigation and interaction patterns across Streams, Consumers, KV buckets, Object Store buckets, Subjects, and Services.

## Features

- 🌐 **Multi-environment management** — register and switch between multiple NATS clusters, with live connection/health indicators and staleness awareness.
- 📊 **Unified dashboard** — cross-resource health summary with drill-down into any area.
- 🧵 **JetStream** — browse streams and consumers; inspect configuration, state, backlog, and health; create/update/delete with safeguards; peek at stored messages.
- 🗝️ **Key-Value Store** — browse buckets and keys; inspect values, metadata, and revisions; distinguish current / deleted / superseded states; overwrite warnings on coordination data.
- 📦 **Object Store** — browse buckets and objects; upload, download, replace, and delete with size and impact warnings.
- 🛰️ **Services** — discover NATS micro services; inspect endpoints, versions, and health; send test requests with side-effect warnings.
- 📡 **Core NATS** — explore subjects, subscriptions, connected clients, and traffic; publish test messages and subscribe to live streams.
- 🕸️ **Relationship map** — navigate safe cross-resource relationships for streams, consumers, KV, object store, services, subjects, and monitoring topology.
- 🔎 **Global search & bookmarks** — cross-resource search and filtering; bookmark frequently used resources.
- 🔐 **Authentication, RBAC & audit** — role-based access (ReadOnly / Operator / Administrator), environment-scoped policies, and a searchable audit log of all state-changing actions.
- ⚡ **Built for scale** — virtualized lists for 1k+ resources, bounded NATS timeouts, and sub-second search.

## Architecture

A modular monolith using Clean Architecture (Ports & Adapters):

| Layer | Project | Responsibility |
|---|---|---|
| Domain | `NatsManager.Domain` | DDD aggregates, value objects, enums. No external dependencies. |
| Application | `NatsManager.Application` | Use cases (commands/queries), output ports, FluentValidation validators. No framework references. |
| Infrastructure | `NatsManager.Infrastructure` | NATS adapters (NATS.Net v2), EF Core repositories (SQLite default, PostgreSQL optional), auth services. |
| Web | `NatsManager.Web` | ASP.NET Core Minimal API endpoints, presenters, middleware, DI composition. |
| Frontend | `NatsManager.Frontend` | React 19 + Mantine 9 SPA organized by feature folders. |
| Orchestration | `NatsManager.AppHost` / `NatsManager.ServiceDefaults` | .NET Aspire local orchestration, OpenTelemetry, health checks, resilience. |

**Bounded contexts** (mirrored on backend and frontend): `Audit`, `Auth`, `CoreNats`, `Dashboard`, `Environments`, `JetStream`, `KeyValue`, `Monitoring`, `ObjectStore`, `Relationships`, `Search`, `Services`.

**Storage**
- **SQLite** (default) or **PostgreSQL** — application data (environments, users, audit trail, bookmarks, preferences). See [`docs/database.md`](./docs/database.md) for provider selection and migration commands.
- **NATS** — live resource state (streams, consumers, KV, Object Store, services) is always read from the cluster.

**Deployment** — a single OCI container serves the API and the built SPA. Local development uses .NET Aspire to orchestrate NATS, backend, and the Vite dev server.

## Tech Stack

**Backend**
- .NET 10 · ASP.NET Core Minimal APIs
- EF Core 10 (SQLite default · PostgreSQL via Npgsql opt-in)
- [NATS.Net](https://github.com/nats-io/nats.net) v2
- FluentValidation · Serilog
- xUnit v3 + Microsoft Testing Platform, Shouldly, NSubstitute

**Frontend**
- React 19 · TypeScript (strict)
- Mantine 9.1.1 · Tabler Icons · Recharts · @xyflow/react
- TanStack Query · TanStack Virtual · React Router
- Vite · Vitest · React Testing Library · MSW

**Orchestration & Tooling**
- [.NET Aspire 13.2](https://aspire.dev/) (AppHost + ServiceDefaults)
- Playwright (E2E tests)
- ESLint · Prettier · `dotnet format`

## Getting Started

### Prerequisites

- [.NET 10 SDK](https://dotnet.microsoft.com/download)
- [Node.js 22 LTS](https://nodejs.org/) and the latest npm (`npm install -g npm@latest`)
- [Docker](https://www.docker.com/) (for Aspire-managed NATS and OpenIdentityStack sample IdP containers)
- [Aspire CLI](https://aspire.dev/) (recommended — see install instructions below)

**Install the Aspire CLI** (the recommended way to run the stack):

```bash
# Linux / macOS
curl -sSL https://aspire.dev/install.sh | bash

# Windows (PowerShell)
irm https://aspire.dev/install.ps1 | iex
```

After installation, verify with `aspire --version`.

### Run the full stack with Aspire (recommended)

```bash
aspire run
```

This launches:

- A **NATS** container with JetStream enabled
- **OpenIdentityStack** containers (PostgreSQL, db migrator, API, and AdminWeb) as a sample OpenID Connect identity provider
- The **backend** ASP.NET Core API
- The **frontend** Vite dev server
- The **Aspire Dashboard** (logs, traces, metrics) — URL is printed to the console

For local development, Aspire may assign the NATS host port dynamically. Use the NATS endpoint shown in the Aspire console output or dashboard rather than assuming `4222`. The Aspire-managed NATS resource also uses the `nats-username` and `nats-password` parameters, so use those same values when registering it as an environment in the app.

OpenIdentityStack is enabled by default in the AppHost and is wired to the NATS Manager login page as an OpenID Connect provider. Its seeded development admin user is `admin@localhost.dev`; set the `openidentitystack-admin-password` Aspire parameter for that account. Set `OPENIDENTITYSTACK_ENABLED=false` to skip the sample IdP, or `OPENIDENTITYSTACK_IMAGE_TAG=<tag>` to override the default OpenIdentityStack container tag.
### Run components manually

<details>
<summary>Backend</summary>

```bash
cd src/NatsManager.Web
dotnet restore
dotnet tool restore
dotnet ef database update --project ../NatsManager.Infrastructure
dotnet run
```

The URL and port are printed by `dotnet run` (Swagger at `/swagger`, health at `/health`).
</details>

<details>
<summary>Frontend</summary>

```bash
cd src/NatsManager.Frontend
npm install
npm run dev
```

Vite dev server at `http://localhost:5173`.

Builds and type checks use TypeScript 7 through the `@typescript/native` npm alias.
The `typescript` alias supplies the TypeScript 6 JavaScript API required by
typescript-eslint, following Microsoft's [side-by-side setup](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6.0).
Keep both aliases when updating TypeScript; `tsc` runs the native compiler and `tsc6` runs the compatibility compiler.
</details>

<details>
<summary>NATS (standalone container)</summary>

```bash
docker run -d --name nats-dev \
  -p 127.0.0.1:4222:4222 -p 127.0.0.1:8222:8222 \
  nats:latest -js -m 8222
```

For this local container, set **Monitoring URL** to `http://localhost:8222` when
registering the environment. Keep the [monitoring port](https://docs.nats.io/learn/monitoring/monitoring-endpoints) private.
</details>

### First steps

1. Before starting the app against an empty database, provide the required startup settings: `Encryption:Key`, `BootstrapAdmin:Username`, and `BootstrapAdmin:Password` (for example via Aspire parameters or environment variables). When running the full stack through Aspire, also set the `nats-username` and `nats-password` parameters for the local NATS resource.
2. Start the stack via Aspire.
3. Open the frontend URL shown in the Aspire Dashboard.
4. Sign in using the bootstrap admin credentials you configured.
5. Go to **Environments** and register a NATS server using the endpoint provided by Aspire for the NATS resource, together with the `nats-username` and `nats-password` values you configured. If you started NATS with the standalone Docker command above, use `nats://localhost:4222` because that command explicitly maps port `4222` and does not enable authentication by default.
6. Test the connection — a green "Available" status indicates success.
7. Explore JetStream, KV, Object Store, Services, and Core NATS for that environment.

### Core NATS subject and client discovery

An administrator can set **Monitoring URL** on each environment. Use the HTTP
or HTTPS base URL reachable from the backend, without credentials, a query
string or a fragment. A path prefix is allowed. Set each environment's own
URL when connecting to multiple HTTP-only monitors.

When this field is blank, discovery uses `CoreNats__Monitoring__BaseUrl` if
configured. This fallback is shared across environments. Aspire supplies it
for its local NATS server. With neither setting, discovery uses HTTPS on the
NATS host and port 8222 (or `CoreNats__Monitoring__DefaultPort`). Discovery
does not follow redirects or switch to another endpoint on failure.

### Using PostgreSQL

SQLite is the default and requires no configuration. To run the application against
PostgreSQL instead — for production or shared deployments — set:

```bash
Database__Provider=Postgres
ConnectionStrings__DefaultConnection=Host=db.internal;Port=5432;Database=natsmanager;Username=natsmanager;Password=...
```

For local development with `aspire run`, set `DATABASE_PROVIDER=Postgres` and the AppHost
will provision a PostgreSQL container automatically:

```bash
DATABASE_PROVIDER=Postgres aspire run
```

See [`docs/database.md`](./docs/database.md) for full details: provider selection, the EF
migration commands per provider (each provider owns its own migration set under
`Persistence/Migrations/{Sqlite,Postgres}/`), and provider-specific notes.

### Request pipeline protections

After sign-in or a change of identity, API clients should call `GET /api/auth/me`.
Keep the returned cookies in the same client and copy the `X-XSRF-TOKEN` response
header into the matching request header for POST, PUT, PATCH and DELETE requests.
The browser app does this automatically. Clients that previously read the
`XSRF-TOKEN` cookie must switch to the response header. Serve the app over HTTPS
and preserve this header through any reverse proxy.

If a proxy terminates TLS and forwards HTTP to the app, set
`Security__KnownProxies__0=192.0.2.10` to the proxy's actual IP address as seen by
the app. Use `__1`, `__2` and so on for additional proxy addresses. Configure each
proxy to overwrite `X-Forwarded-Proto` with the original request scheme. The app
trusts only the immediate proxy for this header and ignores it by default.
This setting does not change the client IP used for rate limiting.

Antiforgery validation, rate limiting and HTTPS redirection are all **on by default** — a
deployment that configures nothing runs fully protected, and none of them is keyed off the
hosting environment name. They exist as switches only so automated tests can opt out
explicitly, one at a time:

```bash
Security__EnableAntiforgery=false        # skip X-XSRF-TOKEN validation on unsafe /api calls
Security__EnableRateLimiting=false       # skip the login limiter (5 attempts/min per IP)
Security__EnableHttpsRedirection=false   # serve plain HTTP (already off in Development)
```

Turning any of these off in a real deployment removes a protection. `WebSecurityPipelineTests`
covers the shipping defaults, so flipping one accidentally fails the build.

## Project Structure

```text
src/
├── NatsManager.AppHost/           # .NET Aspire orchestrator (dev only)
├── NatsManager.ServiceDefaults/   # Shared Aspire config (OTel, health, resilience)
├── NatsManager.Domain/            # DDD aggregates, value objects
├── NatsManager.Application/       # Use cases, ports, validators
├── NatsManager.Infrastructure/    # NATS adapters, EF Core repositories, auth
├── NatsManager.Web/               # Minimal API endpoints, DI, Dockerfile
└── NatsManager.Frontend/          # React 19 SPA (Vite)
    └── src/features/{audit,auth,core-nats,dashboard,environments,
                      jetstream,kv,objectstore,search,services}/

tests/
├── NatsManager.Domain.Tests/
├── NatsManager.Application.Tests/
├── NatsManager.Infrastructure.Tests/
├── NatsManager.Web.Tests/         # API + contract tests
├── NatsManager.Integration.Tests/
└── NatsManager.E2E.Tests/         # Playwright E2E

specs/                             # Feature specifications (plain documentation)
└── 001-nats-admin-app/
    ├── spec.md                    # Functional specification
    ├── plan.md                    # Implementation plan
    ├── data-model.md
    ├── contracts/
    ├── research.md
    ├── quickstart.md
    └── tasks.md
```

## Development

### Build

```bash
dotnet build
cd src/NatsManager.Frontend && npm run build
```

### Test

```bash
# Every backend suite, including integration and E2E
dotnet test

# Frontend unit tests
cd src/NatsManager.Frontend
npm test
npm run test:coverage

# Type-check src *and* the test files (what `npm run build` runs first)
npm run typecheck
```

`NatsManager.Integration.Tests` and `NatsManager.E2E.Tests` start the Aspire AppHost with a
real NATS container (E2E also drives a Playwright browser), so they need Docker running.
They fail rather than skip when it is unavailable. `DatabaseInitializerPostgresTests` is the
one suite that skips without Docker — except under CI, where it fails instead, so missing
coverage is never reported as a pass.

**Which suites gate a PR.** `pr-actions.yml` runs the frontend tests, four .NET unit suites,
`Integration.Tests` and the Playwright `PreloadTests`. The frontend tests check the production
bundle and gzip sizes. Playwright checks when Chromium requests the modules from Vite.
The full `E2E.Tests` suite runs [nightly](.github/workflows/e2e-nightly.yml) and can also be
triggered from the Actions tab.

**Code coverage.** The [SonarQube workflow](.github/workflows/sonarqube.yml) collects frontend
LCOV and .NET XML reports from Domain, Application, Infrastructure, Web and Integration.
It also runs tests for the guidance checker and report validator and uploads Python coverage.
The job summary shows application line hits before SonarCloud applies its new-code rules. A PR
without executable changes can have a summary but no new-code percentage. Playwright
preload checks run separately without coverage.

1. Save a token with Execute Analysis for this project as `SONAR_TOKEN` in both the
   repository's Actions and Dependabot secrets. Dependabot cannot use Actions secrets.
2. In SonarQube Cloud, turn off **Administration > Analysis Method > Automatic Analysis**
   for this project. Only CI analysis can import test coverage.
3. Run the SonarQube workflow on `main` to establish the baseline. Verify coverage on
   the project dashboard and the next PR's analysis for the matching commit.

The upload job fails if the token is missing, a report has no application hits, or the
quality gate fails. Draft PRs and PRs from forks do not run the credentialed job.

### Lint & format

```bash
dotnet format whitespace && dotnet format style
cd src/NatsManager.Frontend && npm run lint
```

Both are enforced in CI (`.github/workflows/pr-actions.yml`) alongside the test suites.

Plain `dotnet format` also runs analyzer fixes that can change behavior, so CI checks only whitespace and style.

### Production container

```bash
# Docker
docker build -t nats-admin:dev -f src/NatsManager.Web/Dockerfile .
docker run -d --name nats-admin \
  -p 8080:8080 \
  -v nats-admin-data:/data \
  -e ConnectionStrings__DefaultConnection="Data Source=/data/natsmanager.db" \
  -e Encryption__Key="<base64-encoded-32-byte-key>" \
  -e BootstrapAdmin__Username="admin" \
  -e BootstrapAdmin__Password="<replace-with-a-strong-password>" \
  nats-admin:dev

# Use Docker image format so Podman retains the HEALTHCHECK.
podman build --format docker -t nats-admin:dev -f src/NatsManager.Web/Dockerfile .
podman run -d --name nats-admin \
  -p 8080:8080 \
  -v nats-admin-data:/data \
  -e ConnectionStrings__DefaultConnection="Data Source=/data/natsmanager.db" \
  -e Encryption__Key="<base64-encoded-32-byte-key>" \
  -e BootstrapAdmin__Username="admin" \
  -e BootstrapAdmin__Password="<replace-with-a-strong-password>" \
  nats-admin:dev
```

The container checks `/alive` for the plain-text response `Healthy`. This checks process liveness only. Database and NATS readiness are separate concerns.

If image build fails due to local proxy/network constraints, you can retry on Linux with `--network host`.

Generate `Encryption__Key` from 32 random bytes, for example with
`openssl rand -base64 32`, and keep the same value for the lifetime of the
database so stored environment credentials remain decryptable.
`BootstrapAdmin__Username` and `BootstrapAdmin__Password` are required the
first time the container starts with an empty database. Once the database
contains users, the app can start without those variables; if they remain
configured, startup will keep the matching bootstrap admin account active and
synchronized to that password.

#### Single sign-on from a container

Set `Oidc__Enabled`, `Oidc__Authority`, `Oidc__ClientId` and `Oidc__ClientSecret` to offer
OpenID Connect sign-in. `Oidc__Authority` must be the address that browsers use and that the
identity provider puts in its tokens. If the container cannot reach the provider there, for
example because it is `http://localhost:7400`, also set where it can:

```bash
Oidc__Authority=http://localhost:7400/
Oidc__BackchannelEndpoint=identity:8080   # host:port, without a scheme
```

Only the container's own connections to the authority go to that endpoint. They keep the
authority's URL, Host header and scheme, so an `https` authority still needs a certificate for
its public name there.

## Performance Targets

- First Contentful Paint ≤ 1.5s · Time to Interactive ≤ 2.0s
- API p95 ≤ 1s · 1k-item list render ≤ 200ms
- Initial JS bundle ≤ 300 KB gzipped
- Supports up to ~10,000 resources per environment

## Specifications

This project is built with a spec-first approach. Full specifications, architecture decisions, data model, API contracts, and task breakdown live in [`specs/001-nats-admin-app/`](./specs/001-nats-admin-app/). Higher-level documents:

- [`nats-management-functional-spec.md`](./nats-management-functional-spec.md)
- [`nats-management-technical-architecture.md`](./nats-management-technical-architecture.md)

## Contributing

Contributions are welcome! Please:

1. Open an issue to discuss significant changes before submitting a PR.
2. Follow the patterns documented in `.github/instructions/` for the layer you are touching.
3. Ensure tests and linters pass (`dotnet test`, `npm test`, `dotnet format`, `npm run lint`).
4. Keep changes scoped and include tests for new behavior.

## License

Released under the [MIT License](./LICENSE).

## Acknowledgements

- [NATS.io](https://nats.io) and the [NATS.Net](https://github.com/nats-io/nats.net) client team
- [.NET Aspire](https://aspire.dev/) · [Mantine](https://mantine.dev/) · [TanStack](https://tanstack.com/)
