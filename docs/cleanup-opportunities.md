# Cleanup opportunities

Researched 2026-12-14 at commit 48b3b60. Four agents covered the backend, frontend, tests, and docs/tooling. A fifth agent, given the draft list and told to refute it, corrected several estimates.

**Review status:** the review was meant to run on Gemini 4 Neon, but that model was unavailable (Antigravity quota exhausted, Copilot reported the model as not available). A Claude agent stood in, so treat this list as not yet reviewed by a different model family.

**Basis:** static reading only. Nothing was built, run or changed. LoC figures are net estimates: deletions are counted, replacement code is estimated. "Unused" means no caller in this repository; external API clients cannot be ruled out.

Path prefixes: `FE` = `src/NatsManager.Frontend/src`, `Web` = `src/NatsManager.Web`, `App` = `src/NatsManager.Application`, `Infra` = `src/NatsManager.Infrastructure`, `E2E` = `tests/NatsManager.E2E.Tests/Tests`.

## Top 10

Ranked by value relative to risk, not by line count.

| # | Description | Net LoC (production / test / docs) | Impact | Risk |
|---|---|---|---|---|
| 1 | Remove the TanStack DB read model | -1,170 / -300 / 0 | High | Medium |
| 2 | Delete four agent skills written for another product (SmartLab) | 0 / 0 / -918 | High | Low |
| 3 | Fix tests that pass when the feature is broken; remove redundant E2E tests; share helpers | 0 / -275 / 0 | High | Medium |
| 4 | Handle mutation errors centrally; use one confirmation helper for destructive actions | about 0 | High | Low |
| 5 | Delete dead backend code, including a second, unused authorization service | -276 / -60 / 0 | Medium | Low |
| 6 | Remove the unused cluster topology and relationship node endpoints | -332 / -522 / small | Medium-High | Medium |
| 7 | Replace repeated permission and confirmation checks with endpoint filters | -89 / +40 / 0 | Medium-High | Medium |
| 8 | Delete finished plans and task lists; correct stale agent instructions | 0 / 0 / -1,880 | Medium-High | Low |
| 9 | Remove frontend leftovers, unused packages and components; use one Suspense boundary | -574 / -95 / 0 | Medium | Low |
| 10 | Add a factory for repeated relationship edge and node construction | -175 / +100 / 0 | Medium-High | Medium |
| | **Approximate total** | **-2,600 / -1,100 / -2,800** | | |

### 1. Read model

- `FE/read-model` is 1,102 production and 323 test lines.
- The streams, consumers, environment status and selected environment collections are written but never read. The relationship node and edge collections are read only by `use-relationship-map-projection.ts`, which nothing imports except its barrel.
- Live readers: `FE/features/dashboard/DashboardPage.tsx:13`, `FE/features/monitoring/hooks/useMonitoringHub.ts:6`, `FE/features/search/hooks/useSearch.ts:4`.
- Replace the monitoring part with hook state that keeps deduplication, sorting, the 120-snapshot cap and the reset on environment change. This also fixes the stale dashboard bug below.
- The read model was introduced deliberately in #113. Confirm that the rollout has been abandoned.

### 2. SmartLab skills

- `.github/skills/{application-usecase-creator,backend-unit-test-creator,ddd-aggregate-creator,vitest-rtl}`: 313 + 143 + 215 + 247 lines.
- They prescribe SmartLab project names, AutoFixture, event sourcing and Nx, none of which this repo uses. `.github/instructions` already covers these topics.

### 3. Tests

No test lacks an assertion outright. The problem is assertions that do not check what the test name says.

- `E2E/EnvironmentCrudTests.cs:86-91`: the delete check runs only if the delete succeeded.
- `E2E/AuditLogTests.cs:53-85`: two filter tests end in a one-second sleep and never check the result.
- `E2E/JetStreamTests.cs:80-151, 210-236`: delete, purge and search do not verify their effect.
- Unit and web examples: `tests/NatsManager.Web.Tests/Endpoints/ObjectStoreEndpointTests.cs:89-100` accepts 404 or 500; `tests/NatsManager.Application.Tests/Modules/KeyValue/KvCommandQueryTests.cs:195-218` never checks the decoded bytes.
- Eight E2E tests duplicate stronger ones. Rewrite `KeyValueTests.CanPutAndViewKey` (`:74-128`) instead of deleting it: it never puts or views a key.
- Ship the assertion fixes separately from the helper refactor. Stricter tests may expose real bugs.

### 4. Mutation errors and confirmations

- Of 28 mutations, only the publish form and the service test dialog show an error. `showError` in `FE/shared/notifications.ts:12` is never called. Add a `MutationCache` `onError` handler, with an opt-out for those two.
- These act on a single click: `FE/features/objectstore/ObjectStorePage.tsx:79,154`, `FE/features/environments/components/EnvironmentList.tsx:137`, `FE/features/admin/UsersPage.tsx:72,130`. The object store hooks send `X-Confirm: true` regardless (`useObjectStore.ts:67,94`).

### 5. Dead backend code

- `IAuthorizationService` and its implementation are only defined and registered (`Web/Configuration/WebApplicationBuilderExtensions.cs:84`).
- Unused members: `INatsConnectionFactory.TestConnectionAsync`, the string overload of `INatsHealthChecker.CheckHealthAsync`, `IEnvironmentRepository.GetByNameAsync` and `GetAllAsync`.
- Unused in cluster monitoring: six `Get*Async` methods on `IClusterMonitoringAdapter` and the healthz path.
- Smaller leftovers: the `KeyOperation` enum, two exceptions created only by tests, `LogStreamsListed`, commented-out template code in ServiceDefaults, and the `Aspire.NATS.Net` package.

### 6. Unused endpoints

- `GET .../monitoring/cluster/topology` (`Web/Endpoints/MonitoringEndpoints.cs:23, 63-108`). The topology tab uses the overview response instead.
- `GET .../relationships/nodes/{nodeId}` (`Web/Endpoints/RelationshipMapEndpoints.cs:35, 209-250`). Its only frontend caller, `useRelationshipNode`, is itself unused.
- Both are in written API contracts, which need updating. Add a web test for the relationship map endpoint first; it has none.

### 7. Endpoint filters

- 17 handlers repeat the `HighImpactActionGuard` call and 7 repeat the `X-Confirm` check, in two styles.
- Run the permission filter before the confirmation filter, or some 403 responses become 400.
- Only 2 of the 17 routes have a production-403 test. Cover all 17 before refactoring.

### 8. Finished plans, task lists and agent instructions

- Delete now: `docs/backend-deferred-work-plan.md`, `docs/plans/split-jetstream-adapter.md`, `docs/plans/frontend-query-key-factories.md`, and the task lists for specs 001, 002, 003 and live monitoring.
- Two task lists still hold real gaps: relationship map (23 open) and cluster observability (59 open, mostly built). Move the gaps to issues, then delete another 447 lines. Examples: relationship T056 (apply all filters) and T028-T032 (missing tests); cluster T036 (sorting) and T054 (stale-data banner).
- `AGENTS.md` points to a finished plan. `.github/instructions/infrastructure.instructions.md:14` names a deleted class. The instruction files disagree on whether plain `dotnet test` works.

### 9. Frontend leftovers

- Unreferenced: `App.css`, `index.css`, the template images, `@tanstack/react-virtual`, `@tanstack/query-db-collection`, `msw` and `prettier`.
- Used only by their own tests: `ConfirmActionDialog`, `ContextHelp`, `EnvironmentBadge`. Decide item 4 first, as it could reuse the dialog.
- `FE/App.tsx` wraps all 20 routes in identical `<Suspense>` elements. One in `AppLayout` is enough (about -126 lines).
- Compare production builds before dropping the PostCSS config.

### 10. Relationship sources

- `Infra/Relationships/Sources/*.cs` has 14 near-identical edge blocks, 303 lines in total.
- Only the KeyValue and ObjectStore sources have tests. Write tests for JetStream, CoreNats, Services and Monitoring first.
- Three blocks need non-default confidence, status or timestamp values.

## Bugs found along the way

Found by reading the code. Only the first was reproduced. Fix the rest before the cleanup.

1. **Authorization gap (fixed after this research).** Users with no role for an environment could read its details, dashboard, relationship map, services, streams and bucket lists. These routes now use the `EnvironmentReadAccess` policy, and the environment list returns only readable environments.
2. **Services page likely crashes when a service exists.** The backend always sends `Stats: null` (`Infra/Nats/ServiceDiscoveryAdapter.cs:101`), and `FE/features/services/ServicesPage.tsx:54,56,116,120` reads it without a null check. The test dialog also renders a `{ response }` object as text (`ServiceEndpoints.cs:57`).
3. **Dashboard shows stale data after visiting Monitoring.** `useMonitoringHub` never records a disconnect when it unmounts, and the dashboard prefers that stored state over fresh polling.
4. **The relationship map's resource type filter does nothing.** It is parsed at `RelationshipMapEndpoints.cs:127,141` and never read.
5. **Monitoring URL is dropped at registration.** The form shows the field, but the register request and command do not include it.

## Considered and left out

- **Cluster monitoring rates and history** (about -120 lines more): the unused code is half of an unfinished feature, and the UI already has the rate columns. Decide whether to finish it.
- **Bookmarks and preferences** (about -215 production): no UI creates bookmarks, so search finds nothing, but FR-033 requires them.
- **Permission manifest fallback** (about -170 production): unreachable, but spec 003 requires it.
- **Technical architecture document** (about -740) and **001 API contract** (about -1,170): both have drifted. They need a rewrite or a replacement, not plain deletion.
- **Copilot spec-kit files** (about -2,930): vendored, so little maintenance is saved, and Copilot may still use them. Removed since.
- **EF migrations, security version pins and single-implementation ports:** keep. Deployed databases, patched dependencies and tests rely on them.
