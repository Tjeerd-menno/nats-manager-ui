# nats-admin-ui Development Guidelines

## Active Technologies
- Backend: C# / .NET 10, ASP.NET Core Minimal APIs and SignalR, EF Core on SQLite, NATS.Net v2, FluentValidation, Serilog, .NET Aspire
- Frontend: TypeScript (strict), React, Mantine, TanStack Query, Recharts, Vite, Vitest
- Versions live in Directory.Packages.props and src/NatsManager.Frontend/package.json; do not repeat them here.

## Project Structure

```text
src/
  NatsManager.AppHost/           # .NET Aspire orchestration
  NatsManager.Application/       # Use cases, ports, validators
  NatsManager.Domain/            # DDD aggregates, value objects
  NatsManager.Frontend/          # React 19 + Mantine + Vite
  NatsManager.Infrastructure/    # NATS adapters, EF Core repos
  NatsManager.ServiceDefaults/   # Shared Aspire config
  NatsManager.Web/               # Minimal API endpoints, DI
tests/
  NatsManager.Application.Tests/
  NatsManager.Domain.Tests/
  NatsManager.E2E.Tests/
  NatsManager.Infrastructure.Tests/
  NatsManager.Integration.Tests/
  NatsManager.Web.Tests/
specs/                           # Feature specifications (plain documentation)
```

## Commands

### Check everything before pushing
```bash
python3 .github/scripts/verify.py                      # every pull request gate except dotnet format
python3 .github/scripts/verify.py --skip-integration   # without the tests that need a container runtime
```
Use this instead of running the test projects one after another: it builds once and runs the rest side by side. While you work on one area, run only that area's command below.

### Frontend
```bash
cd src/NatsManager.Frontend
npm test        # Vitest unit tests
npm run lint    # ESLint
```

### Backend — Build
```bash
# Solution file is NatsManager.slnx (XML solution format — no .sln exists)
dotnet build NatsManager.slnx -c Debug

# dotnet build only accepts ONE project path at a time (MSB1008 with multiple paths)
dotnet build src/NatsManager.Web/NatsManager.Web.csproj -c Debug
```

### Backend — Run Tests
Plain `dotnet test` from the repository root is not the supported all-backend test command with xUnit v3 + Microsoft Testing Platform v2. Run unit test projects explicitly (as CI does):
```bash
dotnet test --project tests/NatsManager.Domain.Tests/NatsManager.Domain.Tests.csproj --configuration Debug
dotnet test --project tests/NatsManager.Application.Tests/NatsManager.Application.Tests.csproj --configuration Debug
dotnet test --project tests/NatsManager.Infrastructure.Tests/NatsManager.Infrastructure.Tests.csproj --configuration Debug
dotnet test --project tests/NatsManager.Web.Tests/NatsManager.Web.Tests.csproj --configuration Debug
```

### Backend — Warnings-as-errors
`src/` projects have warnings-as-errors enabled; test projects do not. Common build-breaking warnings:
- **CA1859** — use `ConfigurationManager` (concrete type) instead of `IConfiguration` when the concrete type flows in
- **CA1725** — parameter names on overrides/implementations must exactly match the interface
- **Unused `using` directives** — remove after refactoring endpoint files

## Waiting for CI
A pull request run takes minutes, so do not hold up the session for it.
- Start the wait as a background command and carry on with other work: `gh pr checks <number> --watch --required --fail-fast --interval 20`. `--required` ignores checks that cannot block the merge, and `--fail-fast` returns at the first failure.
- With several pull requests, start one background wait for each. Do not watch them one after another in a loop.
- When you have been asked to merge a pull request once it is green, turn on auto-merge with `gh pr merge <number> --auto --squash` instead of waiting to merge it by hand.
- Do not poll with `sleep` loops.

## Code Style

C# / .NET 10 (backend), TypeScript (frontend): Follow standard conventions

### File editing gotcha
The `create` tool **cannot overwrite existing files**. To replace an existing file from scratch, create a `.new` temp file then use `Move-Item -Force`. Use the `edit` tool for all partial edits to existing files.

<!-- MANUAL ADDITIONS START -->
<!-- MANUAL ADDITIONS END -->
