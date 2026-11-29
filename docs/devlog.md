# Development Log

## EXT-150 — M8 Gate A verification and PR preparation

I started from the human-approved M7 checkpoint and used a clean independent
checkout to compare it with current GitHub main. I matched the spec, decisions
and migration checksum to their approved baselines. I traced the deviation
matrix to the underlying HTTP tests, PostgreSQL readbacks and browser captures.
The graph loader changed after M4 to serve transactional write projections,
so I included a focused final-runtime SQL check.

I carried forward the human decisions on deep graphs, the immediate registration
shape and stored timestamps. I also checked the review corrections for
disposable database identity and startup schema readiness. I updated the
repository instructions for NestJS, the guarded CI sequence and safe legacy
and populated-database runs.

I verified 83 unit tests, 211 database and guard integration tests, seven
graph comparator tests, and the frontend production build. Fresh Compose
matched the complete seed and migration ledger, and 36 final-runtime HTTP
reads matched the graph oracle with the approved SQL ceilings. I reused the
M7 browser journeys and failure and recovery evidence, then checked one
mixed-case badge with Chrome after the sandboxed launch aborted. The
branch-wide whitespace check still flags two archived PostgreSQL
captures. I kept the original capture formatting. Bounded SQL still leaves
payload and encoding growth, remote browser routing still needs frontend work,
and any populated adoption needs its own verified cutover and rollback.

Remote CI, independent M8 review and human approval remain pending.
[Gate A evidence](specs/EXT-150/evidence/m8-verification.md)

## EXT-150 — M7 Docker, CI and React integration

I switched the default Compose backend to the pinned NestJS runtime and put
Prisma migration and the explicit M2 seed in an ordered one-shot service. I
kept the demo volume separate from the legacy and retained M2 volumes. I used
an origin allowlist before body parsing so browser clients receive the
existing structured errors. I replaced the backend CI job with the pinned
Node toolchain and PostgreSQL identity checks, retaining fixture ownership and
cleanup safeguards.

I found that npm retained the Prisma CLI through optional peers with
`--omit=dev` alone. The production install now excludes that chain and keeps
the generated client, adapter and Swagger assets. The local CI-equivalent
run passed 83 unit and 205 integration tests and cleaned up all 94 fixtures.
Six Docker deployment cases passed, including both preparation failures
and repeat startup on the same volume. The frontend build and the isolated
legacy smoke passed. I observed both unchanged React
registration forms in Chromium, including both modal session values, both
409 displays and the UTC and New York calendar checks. The run confirmed
that the persisted timestamp stays exact while Chromium adjusts a skipped
local DST hour. The frontend still uses browser loopback and modal results
appear after reload.

I removed the M7 containers and networks and kept the volumes. The approved
M6 commit is the recovery checkpoint. I left M7 uncommitted for
independent review and human approval. The remote GitHub jobs are pending M8.
[Deployment evidence](specs/EXT-150/evidence/m7-deployment.md)

### Review corrections

I replaced the pasteable CI commands with a strict Bash runbook that captures the new container ID, verifies its health and database identity, and removes only that container on exit. I replaced the table-existence check with a read-only comparison of the approved M2 application catalog through the API's Prisma client. I documented stop-and-up as the supported Compose recovery and exercised failure, recovery, and seeded and populated restarts. I added ownership checks and teardown for deployment-test image tags, override directories, and runtime containers while retaining database volumes.

The independent review reproduced the unsafe shell continuation, startup on a drifted schema, and direct restart after failed preparation. The historical conference-list 500 still lacks an identified exception. The corrected startup probe verifies the schema at boot. Direct restart still bypasses preparation ordering, so recovery uses the documented stop-and-up procedure.

I verified all six runbook cases, a real Docker name collision, and all 21 deployment cases. The fresh and browser-populated demos served their first business request and retained rows, links, and sequence state through supported recovery. Chromium repeated both registration flows and the timezone checks. I ran 83 unit, 211 unique integration, and seven Python tests. One unchanged M4 read hit its existing timeout in the full run and passed on a fresh guarded fixture. I found no regression in the isolated rerun.

## EXT-150 — M6 Swagger and regression coverage

I used OpenAPI 3.1 entity references so a navigation can point to a
complete entity or contain an explicit null. Moving the union inside
`items` kept collection nullability distinct. I checked the examples
against real fixture responses because the same entity has different
immediate and committed navigation states. The cold registration capture
and the reassigned Session PUT were the useful cases for checking this.

I ported the seven xUnit cases through the existing service methods.
For the create case I checked the normalized SQL inputs at the database
boundary and verified the committed row through a separate integration
connection. The missing-update cases assert the controlled 404 contract.

After independent review, I tied each committed Session root navigation
to its FK while preserving nested cycle nulls and the immediate POST
shape. I added Gregorian calendar checks to the emitted finite
timestamp pattern. I restored the approved Swagger 12.1.2 pin and
applied DTO allowlists to the generated components because that release
lacks the decorator option.

I verified both Swagger endpoints, replayed 348 successful responses
and eight structured errors against the emitted schemas, and reran
Prisma generation, the TypeScript build, 83 unit tests, 203 integration
tests and seven comparator tests. The first corrected run timed out on
the reversed deep-chain read. The unchanged case passed on a fresh
fixture and in the full rerun. I verified database and temporary-role
cleanup.

[Detailed M6 evidence](specs/EXT-150/evidence/m6-swagger-regressions.md)

## EXT-150 — M5 Writes, validation and transactions

I kept the approved body-ID rejection and the four discarded React
registration fields. I reused the graph encoder and timestamp projections
for all six writes. The READ COMMITTED registration transaction uses the
database constraints and a separate exact-email lookup to resolve races.

After independent review, I moved error handling to a global Nest filter
and normalized Express parser errors before Nest could expose its default
diagnostics. I preserved the field-level error for malformed IDs on matched
routes and tested the structured 404 on unmatched methods. I validated
Unicode before persistence and used PostgreSQL snapshots to verify that
rejections leave all six business tables unchanged.

I bounded the timeout and cancellation test waits and made cleanup run
even if the HTTP request fails. Both cases again rolled back in PostgreSQL
before readback, and each retry created one registration pair. I ran
180 integration tests, 76 unit tests, seven comparator tests and all 24
list query checks successfully. I verified cleanup of all 91 databases
from the serial run. Large connected graphs retain the response-size
cost recorded in M4.

[Detailed M5 evidence](specs/EXT-150/evidence/m5-writes.md)

## EXT-150 — M4 Remaining reads

I added the five remaining GET routes with fixed root selectors and reused
M3's reachability query, materializer, and active-path encoder. I kept
conference registrations in the Conferences controller and delegated the
read to Registrations. Each selector determines the top-level rows while
the graph follows every reachable relationship.

I hardened the Python comparator and added the tracked legacy write probe
suite. An initial probe and integration run overlapped at the database
inventory check, so I serialized the remaining runs. On the deep
conference fixture, insertion order changed the branch where the legacy
serializer hit its depth limit. I corrected the diagnostic matcher and
retained the valid benchmark pairs.

The HTTP tests passed for all six routes. I verified that changing route
order left the responses byte-equivalent and that committing a terminal
session's new speaker link made a previously separate component visible on
the next request. The final serial run passed 121 integration tests and
verified fixture cleanup. The 76 unit tests and seven comparator tests
also passed.

Independent review found that Express rejected malformed path encoding
before the ID pipe. The HTTP boundary now returns the same field-level
error for those requests. The route-order test describes separate Nest
listeners with different request histories.

The completed matrix included 170 Nest and 164 legacy cold/warm pairs. All 340 Nest exchanges met the SQL ceiling: one business SELECT for empty roots and two for populated roots. Legacy startup seeding made six empty-conference baseline pairs incomparable, so I excluded them.

[Detailed M4 evidence](specs/EXT-150/evidence/m4-list-queries.md)

## EXT-150 — M3: Graph compatibility and bounded SQL

I implemented the first NestJS business endpoint, `GET /api/conferences/{id}/sessions`, using recursive SQL for reachability and an iterative JSON encoder for cycle handling.

The legacy write probes revealed that registration POST responses depend on EF Core tracking history. We agreed to preserve the cold-response shape and keep the new registration's root `conference` null.

Another difference appeared in deep graphs: the legacy serializer failed at depth 32, while Nest returned the complete graph. We accepted this as a legacy limitation and used an independent fixture oracle to verify deeper responses.

During SQL measurement, I found that our log parser missed multiline SELECT statements. I fixed the parser and verified the results against raw PostgreSQL logs.

The final 160 cold and 160 warm trials confirmed one business SELECT for empty lists and two for nonempty lists. Graph comparisons passed, including cycles, inverse relationships and cross-conference data.

The main tradeoff is response size: the 50-session fixture produced 8.33 MB of JSON. Bounded SQL does not mean bounded serialization or memory cost.

M3 passed independent review and was approved for commit. The remaining benchmark comparator and reproduction issues are tracked for M4; resource and concurrency risks remain under TD-005.

[Detailed M3 evidence](specs/EXT-150/evidence/m3-graph-gate.md)

## EXT-150 — M2: Database foundation

I completed the PostgreSQL foundation for the NestJS migration. I used a separate disposable PostgreSQL 14.24 container to avoid touching the existing development database.

**Schema.** Prisma initially generated `SERIAL` columns instead of the legacy `IDENTITY` columns. I adjusted the migration SQL and compared the deployed catalogs. All six tables match the legacy schema, apart from the two approved uniqueness constraints.

**Timestamps.** Prisma's regular `DateTime` conversion loses microseconds. I used parameterized SQL with `timestamp::text` to preserve the stored values. Tests confirmed six-digit precision and safe handling of historical infinity values.

**Demo seed.** I moved the legacy seed into a standalone command. It preserves the original data and relationships, handles concurrent runs, and rolls back completely on failure.

**Legacy adoption.** I also tested migration of a populated legacy database. Compatible data survived unchanged; schema drift, duplicates and unsupported timestamps correctly blocked adoption. Fresh deployment remains the primary path.

**Review.** Independent review uncovered unsafe database test isolation. I replaced fixed database targets with per-run disposable databases and verified the actual PostgreSQL server identity before writes and cleanup. After these fixes, all 74 unit and 55 integration tests passed.

M2 passed independent review and is ready to commit. Next is M3: reproducing the legacy response graph with bounded SQL queries.

[Detailed M2 evidence](specs/EXT-150/evidence/m2-schema-and-seed.md)

## BEVN-101 — Sessions endpoint performance investigation

**Date:** 2026-11-20
**Branch:** `BEVN-101-fix-sessions-n-plus-one`
**Issue:** [#6](https://github.com/maiano/brown-events-pilot/issues/6) — investigated, not fixed

### What I did

Treated this as an investigation, not a fix. I wanted to know whether
`GET /api/conferences/{id}/sessions` really has N+1, measure it on real
PostgreSQL, compare viable fixes, and decide whether a legacy-local patch is
worth it before EXT-150 replaces the backend entirely.

I told the agent to use PostgreSQL server-side statement logs instead of .NET
instrumentation. `AppDbContext` is a singleton, so any per-request counter in
the app is unreliable — the tracker carries state between requests and would
hide what I'm trying to measure.

### What the numbers said

Cold process per fixture, isolated PostgreSQL:

| Sessions | Legacy cold SELECTs | Legacy warm SELECTs |
| ---: | ---: | ---: |
| 0 | 1 | 1 |
| 1 | 8 | 1 |
| 10 | 23 | 1 |
| 50 | 104 | 1 |

At 50 sessions with 25 distinct speakers and 25 distinct rooms, 100 of the 104
SELECTs came from lazy-loaded references and inverse collections. This is
unambiguous N+1, and it only shows on a cold process — warm requests collapse
to 1 because the singleton tracker already has the graph.

Full measurements in
[performance/bevn-101-investigation.md](performance/bevn-101-investigation.md).

### Why neither candidate shipped

**Candidate A — `Include`/`ThenInclude`.** Reduced cold 50-session count to
five SELECTs, but the multi-hop fixture still issued 18 because the formatter
reached navigations outside the include tree. Worse, it reordered the visible
top-level session array — and React renders that array directly. Rejected.

**Candidate B — recursive reachability plus bulk loading.** Constant seven
SELECTs for every nonempty fixture, one for empty/unknown IDs. Preserved JSON
in all 52 paired comparisons. But 10-session cold latency was worse in four of
five pairs, and the effect on other endpoints sharing the singleton tracker is
unverified. A null cycle placeholder also moved inside nested
`attendee.registrations` arrays in six multi-hop responses. Not enough to ship.

### Why I deferred

The legacy backend is weeks away from being deleted. Candidate B is not a
trivial fix — recursive reachability plus explicit EF bookkeeping — and I'd be
writing it to throw it away in EXT-150. A is worse: it breaks ordering that the
UI actually uses.

The right move is to put the acceptance criteria into the EXT-150 spec now:
bounded SELECT count, preserved JSON, cold/warm parity, larger connected
fixture. That's what the investigation document contains, and that's the
contract for the Prisma rewrite.

### What I checked myself

- Reproduced 104 → 1 on cold → warm by hand; the pattern is real, not an
  artifact of the measurement setup.
- Confirmed Candidate A's reorder is visible in the top-level array
  `SessionList.jsx` renders, not only in nested collections.
- Reviewed the 52 paired comparisons and agreed that undocumented nested
  array order is not part of the contract.
- Read both diagnostic scripts end to end and confirmed they're deterministic
  and don't touch dev data before deciding to keep them.

### What I took away

N+1 in serialization is invisible on warm requests. Any measurement that
doesn't reset the process between fixtures will under-report — and in this
codebase, the singleton context makes that trap worse.

"Fewer queries" is not "faster response". Candidate B cut SELECTs from 104 to
7 but only gained ~12% on cold 50-session latency, and regressed at 10.
Response size stayed at 791 KB — bounding queries leaves the serialization cost
intact.

And the biggest one: sometimes the right answer is "don't fix this here". A
deferral with measured evidence and acceptance criteria for the target
architecture is a better outcome than a legacy-local patch that ships an
ordering regression and an unverified tracker interaction.

### Limitations

Latency was measured in Docker-local, not production. Process memory and
production load weren't measured. Candidate B's effect on other endpoints
sharing the tracker was not tested — that's part of why it didn't ship.

### Follow-up

- EXT-150 carries the acceptance criteria from the investigation document.
- Issue #6 stays open, linked from the EXT-150 spec.
- Diagnostic scripts are retained for migration verification, not as
  production code.

**Investigated, NOT fixed.** The human accepted the PostgreSQL baseline, reviewed both temporary prototypes, requested a reassessment of undocumented ordering, and deferred the legacy fix in favor of EXT-150. [Investigation and migration criteria](performance/bevn-101-investigation.md)

- The agent used isolated PostgreSQL statement logs to measure full HTTP responses, counted connection resets separately, and checked the React display sequence independently of nested collection order.
- The human directed the switch to server-side SQL logging before adding .NET instrumentation, accepted the smoke test and full baseline, and clarified that the issue requires preservation of returned data. Neither prototype received production approval.
- Cold SELECTs grew from 1 to 104 across the fixture matrix. Split eager loading still lazy-loaded deeper relationships and reordered visible sessions. Bulk loading capped the measured count at seven and preserved the tested data, but 10-session cold and some warm timings regressed. Effects on other endpoints sharing the tracker remain unverified.
- The investigation showed why measurements must cover serialization and compare cold and warm processes. Fewer queries can coexist with slower HTTP responses. Compatibility checks need complete relationship membership, visible ordering, and explicit rules for unordered nested collections.

## EXT-110 — Revive CI on GitHub Actions

**Date:** 2026-11-13
**Branch:** `EXT-110-revive-ci`
**Issue:** [#5](https://github.com/maiano/brown-events-pilot/issues/5)

### Approach

Analyzed the existing GitLab pipeline before migrating the useful jobs to
GitHub Actions. Selected two independent jobs: backend and frontend, triggered
on pull requests and pushes to `main`, with read-only repository permissions.
The legacy `.gitlab-ci.yml` was removed after confirming that the GitHub
workflow covers both build and test for the current stack.

### Key decisions

- Combined backend restore, Release build, and xUnit tests in one job.
- Preserved frontend `npm ci` and Vite production build in a separate job.
- Dropped Docker publishing — no container registry is configured for this fork.
- Kept the .NET 6 application unchanged; CI installs SDK 6.0.428 explicitly.
- The workflow generates a temporary `global.json` before restore to pin .NET SDK 6.0.428 the runner image ships with newer SDKs that would otherwise be selected.
- Used Ubuntu 22.04 and Node 22; the seven service tests use EF InMemory, so CI needs no PostgreSQL or Compose services.
- Set workflow permissions to `contents: read`.

### Human review

I approved the migration analysis and the exact workflow YAML before the agent
implemented anything. I rejected an earlier proposal to add Docker image
publishing (no registry exists) and an optional dependency cache (not worth
the complexity for a two-job workflow). I verified that the workflow does not
touch application code or dependencies, and that `global.json` is used only to
pin the SDK selection, not to change the application target.

### Validation

- **Workflow lint:** actionlint 1.7.12 — passed; whitespace checks — passed.
- **Diff scope:** reviewed; only `.github/workflows/ci.yml`, `global.json`, and
  removal of `.gitlab-ci.yml`.
- **Backend (disposable .NET 6.0.428 container):** restore and Release build
  succeeded; 7/7 tests passed with the workflow's reuse flags.
- **Frontend (Node 22.23.1 / npm 10.9.8):** `npm ci` and production build
  passed.
- **GitHub Actions PR run:** [✅ both jobs passed](https://github.com/maiano/brown-events-pilot/actions/runs/43510170696). Backend: restore, Release build, 7/7 tests. Frontend: `npm ci`,
  production build. Main-push triggering verified statically only.
- **Observed warnings (pre-existing, not introduced):** 54 backend warnings
  (CS1591 and EF assembly conflict); npm reported 9 vulnerabilities (4
  moderate, 5 high). Neither was addressed in this task.

### Lessons learned

Installing a legacy SDK does not guarantee that it is selected — a CI-only
`global.json` is the reliable way to pin .NET 6 when the runner image ships
newer SDKs. Reusing the solution build when running tests (`--no-build` with
`--no-restore`) keeps the job fast and avoids duplicate compilation. Separating backend and frontend into independent jobs gives clearer failure signals than the legacy three-stage GitLab pipeline (build → test → deploy) did for this two-job verification scope.

### Limitations

The backend remains on unsupported .NET 6; the workflow pins SDK 6.0.428
accordingly. The workflow will need to be updated for NestJS during EXT-150
(different runtime, different test runner, possibly Prisma migrations). The
legacy GitLab pipeline was removed, but if any external mirror still uses it,
that mirror will need its own replacement.

## BEVN-003 — Technical Debt Audit

**Date:** 2026-11-13
**Branch:** `BEVN-003-technical-debt-audit`
**Issue:** [#4](https://github.com/maiano/brown-events-pilot/issues/4)

- **Approach:** I separated read-only discovery, source re-verification, and
  approved documentation. The audit records revision `c4390a6`, covers
  backend/frontend/infrastructure, and explicitly traces blocking async calls,
  EF navigation loading, and CORS. Existing architecture notes were context,
  not proof.
- **Decisions and corrections:** We retained 22 distinct findings (2 High,
  16 Medium, 4 Low), merged overlapping candidates, downgraded unsupported
  security impact, and separated capacity/access-policy questions and
  scheduled CI work from confirmed defects. Each finding has one primary area
  and one migration-impact bucket, with practical before/during/deferred
  recommendations.
- **My verification:** I required exact source evidence and conditional
  failure mechanisms before approving the audit. I reproduced TD-006 with two
  POSTs against the same email and observed two registration rows. I
  reproduced TD-017 in the browser: after modal registration succeeded, the
  registrations list remained stale without a reload. I confirmed TD-001
  (`AddSingleton<AppDbContext>`) and TD-015 (`localhost:5000`) by source only;
  I did not run concurrent load or test from a second machine. I confirmed
  TD-002/003 (`.Result`, synchronous `FirstOrDefault`) by source only; I did
  not reproduce a deadlock. TD-013 I reviewed and agreed to move to a
  deployment-policy question rather than a confirmed defect.
- **Validation:** Re-read Issue #4 through GitHub MCP; checked
  finding/severity/area/bucket totals, required fields, local source-link
  targets and line references, remediation coverage, and whitespace/diff
  scope. Only the audit and this devlog changed; no application tests or
  builds were run for documentation.
- **Limitations:** SQL/N+1 counts, concurrency exceptions, partial-save
  failure injection, deployed access/logging/schema details, and load effects
  remain unverified. No commit, push, PR, or issue changes were performed;
  the written result awaits human review.
- **Lesson:** Separate source mechanisms from measured effects, and
  distinguish automatic removal of legacy APIs from behavior the Prisma
  rewrite must explicitly preserve or correct.

## BEVN-002 — API Documentation

**Date:** 2026-11-12
**Branch:** `BEVN-002-api-documentation`
**Issue:** [#3](https://github.com/maiano/brown-events-pilot/issues/3)

### Approach

The goal was to make the existing ASP.NET Core API understandable and usable through Swagger UI without changing runtime behavior.

I followed an analysis → implementation → independent review → verification workflow. The agent was required to inspect the existing API contract and propose a plan before implementation.

### Implementation

Codex extended the existing Swashbuckle configuration:

- Enabled XML documentation and documented all 12 endpoints across seven paths.
- Added descriptions for the six entity models and their properties.
- Documented request parameters, response schemas, existing 200/404 status codes, and six request-body examples.
- Added an OpenAPI operation filter for anonymous `{ data: ... }` response envelopes and examples.
- Documented existing behavior, including conference-level registration and serialization limitations.

No new dependencies, API routes, authentication, validation rules, or business logic were introduced.

### Independent review and human intervention

A fresh Codex review identified one MAJOR issue: generated examples contained `null` elements in navigation collections, but the OpenAPI schemas rejected them.

I investigated the proposed fix and required validation of both `null` and non-null entity objects to avoid overlapping `oneOf` matches.

The agent implemented `NullableNavigationItemsSchemaFilter` for five affected collections, preserving the original referenced entity schemas.

Subsequent validation exposed another issue: five singular navigation properties used nullable `allOf` wrappers that rejected `null`. The failing examples specifically involved `Session.speaker` and `Session.room`.

I requested a targeted follow-up correction rather than accepting partially valid documentation.

The final solution uses an OpenAPI 3.0-compatible null-only branch:

```yaml
oneOf:
  - $ref: '#/components/schemas/Speaker'
  - type: object
    nullable: true
    enum: [null]
```

A second schema filter corrects the five singular references. Both fixes affect only the generated OpenAPI document, not runtime serialization.

### Final verification

The following checks passed against the freshly generated specification:

| Check | Result |
| --- | --- |
| Docker backend build | PASS |
| OpenAPI 3.0 document validation | PASS |
| Redocly CLI 2.58.2 | 0 errors, 25 warnings |
| Response example validation | 33/33 |
| Request example validation | 18/18 |
| Nullable navigation schema tests | PASS |
| API operation preservation | 12/12 |
| Existing xUnit tests | 7/7 passed |
| Swagger UI browser verification | PASS |
| `git diff --check` | PASS |

The schema checks used `openapi-schema-validator 0.6.3` and `openapi-spec-validator 0.7.2`. They covered valid entities, null values, mixed collections, and invalid input types.

Swagger UI was verified with headless Chrome. All 12 operations expanded successfully without browser or network errors.

### Known limitations

- Redocly reports 25 non-blocking warnings: one missing server declaration, 12 missing `operationId` fields, and 12 missing security declarations.
- XML documentation generation exposes 53 CS1591 warnings for public members outside the documented scope.
- The existing EF Core Relational assembly-version conflict warning remains.
- Runtime HTTP write scenarios were not executed against PostgreSQL. Validation covered generated contracts, examples, Swagger UI, and existing service tests.
- EF Core lazy-loading proxies may produce additional serialization details and cycle-dependent response graphs not fully represented by the declared entity schemas.

These limitations were not addressed because they do not prevent completion of the current documentation task.

## BEVN-001 — Codebase Mapping

**Date:** 2026-11-10
**Branch:** `BEVN-001-codebase-map`

### Approach

Mapped the existing BrownEvents architecture as a prerequisite for the Track B migration.

I deliberately separated analysis and documentation into two stages: understanding and verifying the source code first, then writing the architecture document.

### Session 1 — Analysis and verification

Started Codex with `BEVN-001:` and instructed it to read `AGENTS.md` and Issue #2, inspect the existing backend and frontend, propose the architecture document structure, and wait for approval before writing.

The agent produced:

- Layer responsibilities and entity relationships.
- Four HTTP endpoint traces.
- End-to-end registration walkthrough.
- Existing test coverage inventory.
- Unknowns and assumptions.
- Proposed 10-section document structure.

No files were modified during this session.

### Human verification

Before approving documentation, I asked the agent to substantiate six high-risk findings with exact source references:

| Finding | Verification |
| --- | --- |
| Singleton `AppDbContext` | Confirmed in `Program.cs:11–18` |
| Three blocking `.Result` calls | Confirmed in `ConferenceService.cs` and `SessionService.cs` |
| `EnsureCreated()` instead of migrations | Confirmed in `Program.cs:54–60`; no migration files found |
| Modal `sessionId` ignored by backend | Confirmed through frontend payload, `Attendee` model, and backend binding configuration |
| Missing DELETE registration endpoint | Checked all three controllers |
| Missing authentication/authorization | Checked startup configuration and controller declarations |

I independently verified four critical findings using `rg` and source inspection.

I also required the agent to:

- Support architectural claims with file references.
- Document both covered and uncovered test scenarios.
- Distinguish static-analysis findings from runtime-verified behavior.
- Preserve unknowns rather than present assumptions as facts.

### Key architectural discoveries

The main architectural risks identified were:

- A singleton EF Core `AppDbContext` shared across scoped services.
- Synchronous blocking of asynchronous database operations.
- Registration persistence split across two `SaveChangesAsync()` calls without a shared explicit transaction.
- A frontend/backend mismatch: the modal sends `sessionId`, but the backend does not persist session-level registration.
- No direct tests of `RegistrationService` in the existing seven-test suite.

These findings were documented, not fixed. Remediation is outside BEVN-001 scope.

### Validation and limitations

This task used static source analysis. Application builds, tests, and runtime API verification were not performed.

Findings requiring runtime verification are explicitly distinguished from confirmed source-code behavior in `docs/architecture.md`.

### Lessons learned

The agent's initial analysis was useful, but its conclusions required independent verification. Requesting exact code snippets and checking critical claims myself helped distinguish actual implementation behavior from plausible architectural assumptions.

### Outcome

A second Codex session (high reasoning, fresh context) re-reviewed the document
against issue #2. Findings: no blockers, no major issues; one minor devlog
placeholder (this entry). Verified: ER relationships, three GET traces,
registration persistence, negative claims (no auth, no DELETE, no migrations),
test coverage, and document structure (204 links, anchors, Mermaid syntax).
Unverified and left as stated: runtime query counts, concurrency outcomes,
exception responses.

## EXT-100 — Import Track B as GitHub Issues

Date: 2026-11-09. Branch: `EXT-100-import-issues`.

- I chose **Track B** because it moves the backend from ASP.NET Core to NestJS
while preserving the React frontend and the existing API contract — putting the
whole application on TypeScript, which matches my current stack.
- Read `AGENTS.md`, the assignment README, EXT-100, and every task in the complete Track B route. No other task was implemented.

### GitHub MCP setup

Configured the GitHub MCP server for Codex CLI as follows:

- Created a **fine-grained PAT** scoped to `maiano/brown-events-pilot` with
  `Issues: Read and Write`, `Contents: Read`, `Metadata: Read`. Public
  repositories (like `rolling-scopes-school/ai-native`) are readable by default
  under "Only select repositories", so no explicit grant was needed there.
- Stored the token in `.env`, which is in `.gitignore`. Loading is automatic via
  `direnv`: `.envrc` contains only `dotenv_if_exists .env`, so it is safe to
  commit.
- In `~/.codex/config.toml` the GitHub MCP server is configured with
  `bearer_token_env_var = "GITHUB_PAT_TOKEN"` — the config references the
  variable name, never the token itself, and lives outside the repo.
- Verified with `codex mcp list` (`Auth: Bearer token`, env var
  `GITHUB_PAT_TOKEN`) and `/mcp` inside the session (`github: connected`,
  non-zero tools).

The agent never read `.env`, the MCP config, or the token value. The token was
supplied by the shell environment, not pasted into the session.

### Troubleshooting: MCP failed inside the sandbox

The first launch with `--sandbox workspace-write` showed `github: failed
(0 tools)` in `/mcp`, even though `printenv GITHUB_PAT_TOKEN` was set and
`codex mcp list` reported `Auth: Bearer token`.

Root cause: `workspace-write` blocks outbound network by default. The MCP server
could not reach `api.githubcopilot.com`, and Codex surfaced the failure as an
MCP load error rather than a network error. Confirmed with a `curl` probe inside
the same sandbox profile — without network access the request did not resolve;
with network enabled it returned HTTP 200.

Fix: launch Codex with

    codex --sandbox workspace-write --ask-for-approval on-request \
      -c sandbox_workspace_write.network_access=true

### Imported route

Source: [assignment README](https://github.com/rolling-scopes-school/ai-native/blob/81437a21bd801ad32d6990020c662a6e3a87cdea/test-task/README.md), revision `81437a21bd801ad32d6990020c662a6e3a87cdea`. Task files were read from the same revision. Each issue body is the complete, verbatim task Markdown, including all applicable Pilot additions and original relative links.

GitHub MCP tools used:

- `get_me` — confirmed authenticated account (`maiano`).
- `get_file_contents` — read the README and every Track B task file at the
  pinned revision.
- `search_issues` + `list_issues` — checked for existing open and closed issues
  before creating anything; both returned zero.
- `issue_write` — created 11 issues sequentially in route order.
- `list_issues` — post-write read to verify stored titles, bodies, ordering, and
  the `optional` label on BEVN-101.

| Order | Task | Issue |
| --- | --- | --- |
| 1 | EXT-100 | [#1](https://github.com/maiano/brown-events-pilot/issues/1) |
| 2 | BEVN-001 | [#2](https://github.com/maiano/brown-events-pilot/issues/2) |
| 3 | BEVN-002 | [#3](https://github.com/maiano/brown-events-pilot/issues/3) |
| 4 | BEVN-003 | [#4](https://github.com/maiano/brown-events-pilot/issues/4) |
| 5 | EXT-110 | [#5](https://github.com/maiano/brown-events-pilot/issues/5) |
| Optional, before EXT-150 | BEVN-101 | [#6](https://github.com/maiano/brown-events-pilot/issues/6) |
| 6 | EXT-150 | [#7](https://github.com/maiano/brown-events-pilot/issues/7) |
| 7 | BEVN-115 | [#8](https://github.com/maiano/brown-events-pilot/issues/8) |
| 8 | BEVN-202 | [#9](https://github.com/maiano/brown-events-pilot/issues/9) |
| 9 | BEVN-203 | [#10](https://github.com/maiano/brown-events-pilot/issues/10) |
| 10 | BEVN-205 | [#11](https://github.com/maiano/brown-events-pilot/issues/11) |

### Validation and review status

- Reviewed the `issue_write` payload for the first issue before approving:
  `owner`/`repo` must be `maiano/brown-events-pilot` and not upstream, `title`
  must be `<ID> — <Task name>` with an em dash, and `body` must be complete
  without truncation.
- Approved each `issue_write` individually rather than auto-approving the batch,
  so a bad payload on any of the 11 would be caught before the rest were
  created.
- After creation, opened #1, #6 (label check), and #11 (last in route) in the
  browser to confirm rendering: full body present, correct title format,
  `optional` label on #6.

### Status at end of task

- 11 open issues, matching the Track B route in order.
- All titles and bodies verified against the pinned source revision.
- No commits, pushes, PRs, merges, or issue closures were performed by the
  agent during this task.
- The EXT-100 PR (opened from `EXT-100-import-issues`) references `Closes #1`,
  states Track B, and includes the rationale above.

### Notes

- Relative links inside issue bodies (`../README.md`, `../side-quests/...`)
  point back to the source repository and are preserved verbatim per DoD.
