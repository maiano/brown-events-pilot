# EXT-150 M7 deployment evidence

I started from approved M6 commit `acf226da1323baf58ee822fe9eb48527c5fc2664` on `EXT-150-nestjs-prisma-migration` with a clean tree. The commit remains in place as the recovery checkpoint. The M7 diff is uncommitted. The React and legacy backend files, approved migrations, specification and plan remain byte-for-byte at the baseline.

## Images and effective Compose configuration

The backend uses `node:24.22.3-bookworm-slim`, checked at build against `.node-version`. The build installs locked dependencies with `npm ci`, supplies OpenSSL for the Prisma CLI (3.0.22 in the tested image), generates Prisma Client 7.10.1 and compiles the API and seed. The preparation target retains the Prisma CLI 7.10.1, Prisma config, reviewed migration and compiled seed, and runs both commands in order with shell failure propagation. The runtime runs `node dist/main.js` as the unprivileged `node` user and copies the generated client and compiled application. Its separate locked install omits development, optional and peer dependencies.

| Service | Effective configuration |
| --- | --- |
| `postgres` | PostgreSQL 14, dedicated `nest_demo_data`, no host port, TCP `pg_isready` |
| `prepare` | `backend-nest/` target `prepare`, waits for healthy PostgreSQL, one-shot `db:deploy` followed by `seed:demo` |
| `backend` | `backend-nest/` target `runtime`, waits for healthy PostgreSQL and successful preparation, listens on container port 80, publishes host port 5000 uses a container init process for signal handling, verifies the M2 application catalog through the API’s Prisma client before listening, and probes `/health` |
| `frontend` | Unchanged nginx image, waits for healthy backend, publishes host port 5173, forwards relative `/api/` to `backend:80` over the project network |

`docker compose config --quiet` passed. Rendered JSON confirmed the four services, both Nest build contexts, health conditions, default network, host ports and volume mapping. The final API image was `sha256:86ae8f8f5b18fbc75f1f6d74fe2b11e9d1b04b3bc9ed7714e14ac91ecda1a6ab` (119,305,628 bytes). The preparation image was `sha256:2f80ce2be8871e8db0c61928af30b32e5c3c60c82e328a64dccb56bc9277254b` (342,093,166 bytes). A temporary host Buildx plugin let Colima build from the working tree without changing global Docker configuration. The VM-side build could not read a symlink in the existing frontend dependency tree. The host-side Compose build passed with the original frontend context and Dockerfile.

The legacy .NET opt-in procedure built the retained Dockerfile and returned the three conferences at `localhost:15000` using its own PostgreSQL 14 volume. An early request reached the API during startup and got an empty reply. The documented smoke now retries that condition. Both legacy scratch containers and their network were removed. Its volume was preserved.

## Isolation, migration, and restart

The initial Colima inventory showed no running Compose project. The legacy volume, `brown-events-pilot_postgres_data`, carried the `brown-events-pilot` project and `postgres_data` volume labels. The retained standalone M2 PostgreSQL container `ext150-m2-pg` owned a separate anonymous volume and listened on loopback port 55432. Ports 5000, 5173, 55433 and 15000 were available. Every demo and failure project used its own fresh volume and network. The CI cluster used a separate standalone service, an exclusive volume and loopback port 55433. The legacy and M2 volumes were left attached to their original owners or unmounted as found. No migration or seed connected to either retained database.

The final smoke used project `ext150-m7-final-8ab31` and volume `ext150-m7-final-8ab31_nest_demo_data`, which was absent before startup and mounted only by that project’s PostgreSQL container. It ran PostgreSQL 14.24 with system identifier `7712999201102086180`. The CI-only system identifier was `7712984290732793892`. A fresh demo run applied `20261124212457_init` and seeded the fixture. On repeat, Prisma reported no pending migrations, the seed skipped occupied tables, and startup reached readiness again. The exact ordered table snapshots and sequences are checked against the approved M2 fixture. The verified relationships are shown below. [M2 seed parity](m2-schema-and-seed.md) · [Expected rows](../../../../backend-nest/test/fixtures/legacy-demo-expected.json)

| Table | Count | IDs |
| --- | ---: | --- |
| Conferences | 3 | 1–3 |
| Sessions | 7 | 1–7 |
| Speakers | 3 | 1–3 |
| Rooms | 4 | 1–4 |
| Attendees | 0 | |
| Registrations | 0 | |

Session links in ID order, as `(session, conference, speaker, room)`, are `(1,1,1,1)`, `(2,1,2,2)`, `(3,1,2,3)`, `(4,2,3,1)`, `(5,2,3,2)`, `(6,3,1,1)`, and `(7,3,2,3)`. Conference session counts are 3, 2 and 2.

The failure cases changed only the relevant command's database address to an unused loopback port inside the preparation container. Each ran in its own disposable Compose project. Both exited nonzero and held their API containers in the created state. The migration failure left the migration ledger absent and seed never started. In the seed failure project the migration completed and the conference table remained empty. The valid project stayed healthy during both failures.

## API and browser verification

The initial M7 run recorded a single cold-restart conference-list 500 followed by a successful retry. The original exception was never identified. The liveness handler returns its constant body once the HTTP listener starts. The initial pre-listen query proved database access through Prisma and the existence of the conference table. The independent review demonstrated that the query could pass on an incompatible schema. The correction and verification are recorded below.

The health, conference list, Swagger HTML and OpenAPI JSON requests succeeded on host port 5000. The document declared OpenAPI 3.1.0. The deployment suite also compares nginx's proxy response to the direct API response and checks Swagger CSS and JavaScript.

| Origin and request | Observed browser signal |
| --- | --- |
| `http://localhost:5173`, preflight for POST with `content-type` | 204 with the exact origin, `Content-Type` and the configured methods |
| Configured extra origin `https://approved.example`, same preflight | 204 with the exact configured origin |
| Unrelated origin, same preflight or actual request | 204 preflight and 400 for malformed POST, both without `Access-Control-Allow-Origin` |
| No Origin, health probe | 200 with `{"status":"ok"}` |
| Allowed browser origin, malformed JSON | Structured 400 `VALIDATION_ERROR`, with the exact origin |
| Allowed browser origin, duplicate registration | Structured 409 `DUPLICATE_REGISTRATION`, with the exact origin |

Playwright Core 1.65.1 ran against Chromium 149.0.7827.55 and the Compose-served React application at `http://localhost:5173`. It traversed the conference list, conference detail, session list and session detail, including speaker and room. The browser POSTs returned 201 for standalone, modal without a selected session (`sessionId: null`), and modal with session 1 selected. Each showed the existing success UI. **Back to Conference** refreshed the standalone data. Reloading after closing the modal showed the two modal registrations in the existing list. The standalone and modal repeats both displayed the response body with `statusCode: 409` and `DUPLICATE_REGISTRATION`.

Both forms submitted nonempty phone and company values. The unchanged modal sends an empty dietary value because it has no dietary input. A separate direct POST sent a nonempty dietary value alongside the other three extras. The response and independent PostgreSQL readback excluded the extras. The database held four attendees and four conference-level registrations after the three successful browser submits and one direct submit, with the same seven sessions after both duplicate submissions.

### Persisted dates in Chromium

The browser used `en-US` in both contexts. The conference fixture started shortly after midnight on the spring transition date and ended on the next date. The session crossed New York's skipped hour. Independent PostgreSQL text readback and HTTP values agreed on all four calendar values, including all six fractional digits where supplied.

| Field | PostgreSQL | HTTP |
| --- | --- | --- |
| Conference start | `2026-03-08 00:05:00.123456` | `2026-03-08T00:05:00.123456` |
| Conference end | `2026-03-09 00:15:00` | `2026-03-09T00:15:00` |
| Session start | `2026-03-08 01:55:00.654321` | `2026-03-08T01:55:00.654321` |
| Session end | `2026-03-08 02:15:00.456789` | `2026-03-08T02:15:00.456789` |

| Browser timezone | Conference list and detail | Session list start | Session detail |
| --- | --- | --- | --- |
| UTC | Mar 8 to Mar 9, 2026 | 01:55 AM | March 8, 2026 · 01:55 AM – 02:15 AM |
| America/New_York | Mar 8 to Mar 9, 2026 | 01:55 AM | March 8, 2026 · 01:55 AM – 03:15 AM |

New York normalized the nonexistent 02:15 local time to 03:15. The timestamp strings and near-midnight dates stayed as persisted under spec §12. The browser bundle still calls its own host at `http://localhost:5000`. Remote operation requires the separate frontend API-base or same-origin routing follow-up. [Spec §12](../spec.md#12-api-integration-and-performance-test-matrix)

## Backend CI replacement

The existing `backend` job checks out with existing read permissions, pins Node from the backend version file and caches npm downloads by the backend lockfile. `npm ci` installs the locked tree. Prisma generation provides the TypeScript client, the build checks the production entrypoint and the unit run compiles and exercises the Vitest suites. CI verifies the PostgreSQL 14.24 service ID, health, image, loopback binding and exclusive volume, then compares SQL cluster system ID, postmaster start, version, database and port against the inspected service. That check precedes migration. Integration uses the same verified cluster and provisions separate synthetic databases, enforcing fixture OID and owner on access and teardown. The CI database receives the migration only. Demo seed is exercised in separately created fixture databases. The frontend job, permissions and triggers are preserved. The workflow no longer contains .NET commands or the previous generated `global.json` step. No tracked `global.json` existed.

Before the independent review, local Node 24.22.3 passed the lockfile install, Prisma generation and TypeScript build. The suites passed 83 unit tests, 205 DB and guard integration tests across 13 files, and seven Python graph-comparator tests. The local integration run verified the service and removed all 94 recorded fixtures. An early run hit the known graph timeout after an execution gap, and exposed the need to isolate the inherited CI service variable in mocked local guard tests and suppress the available npm update notice for subprocess stderr assertions. The full rerun passed with the corrected environment and unchanged graph assertions. The explicit Docker deployment run passed all six cases in 254 seconds. An initial run exceeded local test timeouts during concurrent image builds. I adjusted the Docker test time limits and verified repeat startup through detached Compose and the actual prepare exit status after an attached-log race. The unchanged frontend npm install and Vite production build passed. `actionlint` 1.7.12 and `git diff --check` were run locally. Actual GitHub job status remains pending M8.

## Packaged dependency review

npm reported three high entries for one advisory chain. Image inspection verified these versions.

| Package | Build and preparation | API runtime |
| --- | --- | --- |
| `prisma` | 7.10.1 | Absent |
| `@prisma/config` | 7.10.1 | Absent |
| `effect` | 3.20.0 | Absent |
| `@prisma/client` and `@prisma/adapter-pg` | 7.10.1 | 7.10.1 |
| `pg` | 8.23.1 | 8.23.1 |
| `@nestjs/swagger` and `swagger-ui-dist` | 12.1.2 and 5.34.1 | 12.1.2 and 5.34.1 |

The Effect advisory is GHSA-7589-6fvf-x4pw / CVE-2026-121707. Preparation runs the CLI against repository-controlled config and migrations with no HTTP listener. The affected chain is absent from the HTTP-serving image. An initial runtime install with only `--omit=dev` retained it via Prisma Client's optional peers. The final install excludes those peers and deployment tests assert that the CLI, config, Effect and TypeScript are absent. A lockfile npm audit with the same omission settings returned zero findings. The frontend install separately reported inherited advisories and M7 leaves its lockfile untouched. [Effect advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw)

## Reproduction

Use the [README demo procedure](../../../../README.md#start-the-local-demo) with a fresh project name and free ports. Before starting, inspect the existing inventory. Confirm the effective demo volume is absent and the backend and frontend ports are free. Stop and report if the target overlaps existing data.

```sh
docker ps -a
docker compose ls -a
docker network ls
docker volume ls
docker compose config --quiet
docker compose -p ext150-m7-review config --services
docker compose -p ext150-m7-review config --volumes
docker compose -p ext150-m7-review up --build -d
docker compose -p ext150-m7-review ps -a
docker compose -p ext150-m7-review logs --tail=100 backend
docker compose -p ext150-m7-review logs prepare
curl -fsS http://localhost:5000/health
curl -fsS http://localhost:5000/api/conferences
curl -fsSL http://localhost:5000/swagger -o /dev/null
curl -fsS http://localhost:5000/swagger/v1/swagger.json -o /dev/null
(cd frontend && npm ci && npm run build)
```

For the deployment suite, use a Docker CLI with Compose supporting `!override` and the Docker builder. This suite creates unique projects with random loopback host ports, then removes the owned containers, networks, project image tags, and temporary overrides. It retains all database volumes. Run from `backend-nest/`.

```sh
export npm_config_update_notifier=false
DEPLOYMENT_TEST=1 npm run test:integration -- deployment \
  --exclude 'dist-test/test/integration/!(deployment).test.js'
```

For CI equivalence, keep loopback port 55433 free and use the repository's Bash runbook. It aborts if the fixture name is already taken. Run from the repository root.

```bash
bash backend-nest/scripts/local-ci.sh
```

The script captures the full ID returned by a successful Docker create, verifies the anonymous volume allocated for that container, starts it by ID, and checks health and the exact loopback binding. The shared database guard then compares the container-local PostgreSQL identity with the same TCP URL used by Prisma. Strict Bash error handling prevents migration after any failed prerequisite. The EXIT trap removes the captured container by ID, preserves its volume, and retains the original failure status. The GitHub job continues to use its own disposable service and fail-fast shell.

For a manual browser rerun, navigate from the first card through **View Details**, the first session's **Details**, and **Register**. Submit a fresh synthetic email and check DevTools for the initial 201 and visible success. Return to the conference and confirm the registration row. Exercise **Register Now** with no selection and then after clicking a session card. Fill distinct synthetic emails and nonempty phone and company values. Inspect the modal requests for null and numeric `sessionId`. Close and reload each time. Repeat an existing email in each form and confirm the displayed JSON and HTTP 409. Query the rows on the disposable database to verify one attendee per new email and only conference-level links.

Create the calendar fixtures against the disposable demo API, recording their returned IDs. Use Swagger or curl to POST a conference with title `M7 Calendar Boundary`, `startDate` equal to `2026-03-08T00:05:00.123456` and `endDate` equal to `2026-03-09T00:15`. POST a session to that conference with title `M7 DST transition`, `startTime` equal to `2026-03-08T01:55:00.654321`, `endTime` equal to `2026-03-08T02:15:00.456789` and `capacity` 12. In PostgreSQL select the four columns as `::text` before comparison to their detail GETs. Open Chromium DevTools **Sensors**, set the timezone to UTC, reload and check the card, details and session time. Repeat with `America/New_York` and compare to the table above.

Check the preflight header directly while the demo is running.

```sh
for origin in http://localhost:5173 https://unrelated.example; do
  curl -sS -i -X OPTIONS http://localhost:5000/api/conferences/1/register \
    -H "Origin: $origin" -H 'Access-Control-Request-Method: POST' \
    -H 'Access-Control-Request-Headers: content-type'
done
```

Use the actual `Access-Control-Allow-Origin` header to determine whether the browser may read a response. The server may still answer an unrelated origin with an ordinary HTTP status.

## Cleanup and review status

I removed the named M7 Compose containers and networks, the CI service container, and the opt-in legacy scratch containers and network. All created database volumes were retained. The original legacy volume and the running M2 container kept their original identities. The approved M6 SHA remains the branch tip. The final diff has no changes under React, the legacy backend, the approved Prisma migrations or the backend dependency lockfile.

### Corrections after independent review

- **Local CI runbook.** The original pasted commands continued after the database guard exited 1. The separate shell still executed the next command, which would have been Prisma migration in the original reproduction block. The executable runbook uses `set -Eeuo pipefail`. It captures the full ID only on successful creation and checks its identity, sole anonymous data mount, healthy status, and exact port. The existing guard also checks exclusive volume use and compares the live database name, PostgreSQL version, system identifier, and postmaster start time through the host port with the captured container's local socket. Cleanup never resolves the reusable name and preserves all volumes.
- **Schema readiness.** One bounded, read-only catalog query runs through the API's Prisma client before it listens. It compares the six permanent application tables, each column's name, type, nullability and identity mode, the approved primary and unique keys, and the required foreign keys including their actions. It also checks each identity sequence's name, ownership, type, start, step, bounds, cache, and cycle setting. Key enforcement flags and backing-index validity are checked. The API exits 1 with a fixed diagnostic on mismatch, connection error, or the 10-second deadline. The probe reads no application rows or current sequence values. It does not perform migrations or repair, validate data semantics or grants, check collation or secondary-index parity, or continuously monitor the database after startup. Adoption still requires the separate M2 procedure.
- **Direct restart policy.** The independent review observed `docker compose restart backend` bring up the empty API with `prepare` still exited 1 after a seed failure. That command is unsupported for starting or recovering an API after failed or unverified preparation. The supported procedure stops the project and uses `up -d --wait` on that same project and volume. Compose evaluates preparation again, then the runbook checks its exit status, health, and the first conference request.
- **Cleanup.** The suite reserves new project names and checks the effective database mounts and network before setup. Teardown removes exact runtime container IDs, temporary override directories, and only the unique project image tags. It removes no volumes and uses no forced image deletion. The interruption case injects an error after creating a container, network, volume, tag, and override.

#### Runbook failure injection

The tests execute the documented Bash entrypoint with controlled Docker, Node, and npm results. A live parallel invocation also hit a real Docker name collision. It returned 1 and left the active CI container's full ID, start time, and mount unchanged.

| Injected result | Exit status | Migration calls | Container cleanup |
| --- | --- | --- | --- |
| Docker create fails | 21 | 0 | No owned ID and no cleanup command |
| Docker name collision | 125 in the injection, 1 with the local Docker daemon | 0 | Existing container untouched |
| Docker start fails after create | 22 | 0 | Captured ID only |
| PostgreSQL is unhealthy | 1 | 0 | Captured ID only |
| Database identity guard fails | 24 | 0 | Captured ID only |
| Guard succeeds | 0 | 1, immediately after the guard | Captured ID only |

#### Production-image readiness cases

The readiness cases use freshly created databases on a deployment-suite PostgreSQL cluster. Each catalog drift case inherits an applied migration ledger from its own migrated template. The valid cases compare all rows and sequence states through an independent PostgreSQL connection. Fresh and repeat Compose cases make their first request to `/api/conferences` immediately after checking health.

| Case | Observed startup result |
| --- | --- |
| Fresh migrated and seeded Compose database | Health and first conference list both return 200 with IDs 1–3 |
| Valid migrated empty database | Starts, returns an empty conference list, and preserves rows and sequences |
| Valid populated database | Starts, returns the seeded rows, and preserves rows and sequences |
| Unreachable PostgreSQL | Exits 1 before the HTTP listener |
| Renamed `rooms` table | Exits 1 before the HTTP listener |
| Renamed `conferences."Title"` or `speakers."FirstName"` | Exits 1 before the HTTP listener |
| `sessions."Capacity"` changed to bigint or `rooms."Capacity"` made nullable | Exits 1 before the HTTP listener |
| Registration primary key changed, registration uniqueness removed, or session room foreign key removed | Exits 1 before the HTTP listener |
| Room identity sequence increment changed | Exits 1 before the HTTP listener |
| Occupied Compose database with renamed `conferences."Title"` | Migration and seed still exit 0. The API exits 1 before listening and all three rows remain |

#### Browser and populated restart recheck

Chromium 149 reran the unchanged conference and session journeys, standalone registration, both modal session values, duplicate 409 display, persistence after refresh, and UTC and New York rendering. PostgreSQL readback matched the four conference-level registrations and all four exact timestamp values. On that populated volume, the README recovery returned 200 from the first conference list with IDs 1–4. All six application table snapshots, all six sequence values and call flags, and the PostgreSQL system identifier matched before and after. The separate fresh smoke returned IDs 1–3 and served Swagger UI and OpenAPI JSON.

Early attempts overlapped Docker builds, the CI-equivalent suite, and deployment tests. They produced fixture and transport timeouts, and Chromium observed a structured 500 on a session-list request. The completed Chromium rerun succeeded after that CI workload exited. The transient load result does not identify the cause of the historical conference-list 500.

#### Final correction verification

- The rebuilt production images, effective Compose configuration, fresh demo startup, API and Swagger smoke, frontend production build, `actionlint`, and `git diff --check` passed.
- **83 unit tests, 211 unique database/guard integration cases, 21 separate production deployment cases, and seven Python graph comparator tests** passed across the completed runs. The 211 include the six Bash failure-injection cases. The full serial integration run passed 210 and timed out at the existing 30-second limit in the unchanged M4 `sessions roots-50 reversed` case. That exact case passed in 12.29 seconds on a newly guarded PostgreSQL fixture after deployment testing ended. I kept the approved assertion and timeout. The full serial deployment run passed all 21 in about 396 seconds.
- Both preparation failure cases held the backend in the created state. After correcting the injected failure, the supported recovery ran preparation to exit 0 and the first conference request returned 200. The retries used the original disposable cluster and volume. The normal repeat retained the approved M2 demo snapshot and all sequence states.
- Deployment teardown verified that its containers, networks, override directory, and owned image tags were gone. The interrupted setup case also verified that its database volume remained. The local CI EXIT trap removed each successfully created CI container, including the container from the failed full test run. The legacy volume and the retained M2 container, start time, and mount matched the initial inventory. All newly allocated database volumes were retained deliberately.
- Remaining limits are the documented unsupported direct restart path, boot-time catalog verification scope, and local timing variability. The original cold-restart 500 remains undiagnosed.

Targeted independent re-review and human approval are pending. Remote jobs and final acceptance belong to M8.
