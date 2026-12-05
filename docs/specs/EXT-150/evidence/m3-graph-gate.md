# EXT-150 M3 graph gate

The human approved continuing after reviewing the legacy serializer
depth-limit failure. The unchanged legacy sessions endpoint returned
HTTP 500 on the forward `chain-deep` fixture. Nest returned the complete
fixture graph under the approved cycle rules.

The human reviewed all three legacy probes and approved resuming M3. The
registration difference is an intentional deviation under
[spec §6](../spec.md#immediate-write-responses) and
[D06](../decisions.md#d06--verified-business-response-graph).

## Baseline and isolation

The initial working tree was clean on `EXT-150-nestjs-prisma-migration` at
`c1a700d364a5b4fe74850a711be185b93f52d7e5`. Node 24.22.3 and npm 11.19.1
installed the existing lockfile with `npm ci`. The unchanged .NET reference
was built as `ext150-legacy:local` and run on a loopback-only HTTP port for
each process.

The dedicated standalone `ext150-m2-pg` container (`39fb6032209a`) ran
PostgreSQL 14.24, with an exclusive test volume and loopback mapping
`127.0.0.1:55432 → 5432`. The socket and host TCP endpoints reported cluster
`7711850390501732388`, postmaster epoch `1795555092.289777`, and server
version number `140024`. The container-to-container TCP route returned the
same identity and the expected fixture database before each legacy process
started. Each cold or primed write scenario restored the captured legacy
DDL and the same synthetic fixture into a fresh `template0` database. The
populated conference table caused startup seeding to skip the demo data.
All six fixture databases were removed after their recorded OIDs and
ownership were checked. The pre-existing database name, OID and owner
inventory matched before and after the run.

## Legacy probes

The fixture has two conferences, three sessions, two speakers, two rooms,
two attendees and two initial registrations. All initial IDs are explicit.
Session 201 starts in conference 101 with speaker 301 and room 401. Session
202 belongs to conference 102 with speaker 302 and room 402. Session 203 has
null optional links. Attendee 501 starts with registration 601 in
conference 101. Conference 102 starts with registration 602 for a separate
attendee. [Fixture](../../../../backend-nest/test/fixtures/legacy-write-fixtures.sql)

For each write, the cold process made the mutation its first business
request. The primed process made the noted GET requests before the same
mutation. Each variant captured HTTP status and full bodies, the same
process's subsequent GET, a new process's GET on the committed state, and
an independent SQL snapshot. Comparisons ignored only proxy metadata,
nested collection order and the known UTC timestamp formatting/precision
difference for the newly created registration. Nulls and duplicates were
retained in the comparisons.

### POST registration for an attendee registered elsewhere

`POST /api/conferences/102/register` reused attendee 501, kept the original
name despite the changed name in the request, and created registration 1
with `CONFIRMED`. Both requests returned legacy HTTP 200. The future
HTTP 201 is an approved change.

- Cold POST returned 1,310 bytes and root `conference: null`. Its
  `attendee.registrations` was `[null, 601]` by ID. Registration 601 included
  `conference.id: 101` and `attendee: null`. Conference 101 in that branch
  included sessions 201 and 203 and `registrations: [null]`. Session 201
  included speaker 301 and room 401, each with `sessions: [null]`.
- Primed POST first read conference 101 and then conference 102. The write
  returned 2,240 bytes and **a populated root `conference` with ID 102**.
  That branch contained session 202 and registrations `[602, null]` by ID.
  The root attendee contained `[601, null]` with the same prior entry and
  nested graph as the cold request.
- Subsequent B registration GETs returned roots 602 and 1 in observed
  order in both variants, with conference 102 expanded on both roots.
  Subsequent A GETs returned registration 601, whose attendee branch
  reached the new registration in B. The same-process and fresh-process
  GETs were equivalent in each variant after normalization. Their B
  payloads were 4,483 and 4,479 bytes respectively. The newly written
  timestamp used a tracked UTC/seventh-digit value until process restart.

The root `conference` object in the primed POST conflicts with the
unconditional `conference: null` in spec §6. The null's index change within
`attendee.registrations` is within the approved nested ordering rule.
The human confirmed the cold POST shape as canonical. The additional
primed root branch depended on entities previously tracked by EF Core.
Excluding it makes the write response deterministic for the same
committed data. The observed prior-registration subtree is preserved.

### PUT conference with populated collections

`PUT /api/conferences/101` returned HTTP 200 and 1,186 bytes in both
variants. The response showed title `Updated Conference A`, status
`ACTIVE`, and the supplied microsecond timestamps. It included sessions
`[201, 203]` and registrations `[601]`. Each child's `conference` was
null because conference 101 was already on the active path. Session 201
expanded speaker 301 and room 401, each with `sessions: [null]`. Session
203 had null optional links. Registration 601 expanded attendee 501 with
`registrations: [null]`. The immediate PUT and the subsequent same- and
fresh-process GETs had equivalent graphs. The primed variant had read
conference 101 before the PUT.

### PUT session with populated and cleared links

`PUT /api/sessions/201` changed speaker 301 to 302 and room 401 to 402,
kept conference 101, and persisted capacity 19 and the supplied
microsecond timestamps. Both variants returned HTTP 200 and 2,889 bytes.
The primed variant loaded session 201 with its old navigations before
the write. The immediate PUT and both subsequent GETs were equivalent in
each variant. Conference 101 contained sessions `[null, 203]` and
registrations `[601]`. Speaker 302 and room 402 each contained
`sessions: [null, 202]`. Session 202 belongs to conference 102 and
expanded on separate branches.

The later PUT with explicit null optional IDs returned HTTP 200 and
1,021 bytes. The immediate response and both follow-up GETs contained
`speakerId: null`, `roomId: null`, `speaker: null`, `room: null` and
the populated conference 101 with the same inverse-session cycle
placeholder. Independent SQL snapshots confirmed the reassignment and
the clearing of both foreign keys. The tested PUT shapes agreed with
the committed-state rules in spec §6.

### Human decision and future M5 acceptance

- The immediate registration POST returns HTTP 201 with the existing
  registration shape. The root registration has `conference: null`
  regardless of prior requests. For an exact-email reuse, assert that
  the persisted attendee ID, names and email are returned and that
  historical registrations and the new registration's active-path null
  slot are present. Assert `[null]` for a newly created attendee.
- In the reused-attendee case, assert registration 601, conference 101,
  sessions 201 and 203, speaker 301 and room 401, inverse collections,
  explicit nulls and repeated entries by branch. Compare nested
  collections as multisets, retaining multiplicity and null counts.
  Add a fixture that reaches conference 102 through a historical branch
  to prove the explicit null applies only to the root registration's
  `conference` field.
- Repeat these writes after prior GETs, then assert that subsequent GETs
  expose the full reachable graph independently of request history.
  Compare timestamps in immediate responses and subsequent GETs against
  persisted microsecond text.
- For populated PUTs, assert both conference collections, reassigned
  speaker and room, and clearing both optional links. Compare the
  immediate responses with subsequent GETs and independent persisted
  state for cold and primed histories.

## Reproduction and validation

The local diagnostic runner and full HTTP bodies, SQL snapshots and process
logs are outside Git under `/tmp/ext150-m3-probes`. From the repository root
on the same verified local Docker setup:

```sh
git status --short --branch
git rev-parse HEAD
docker build -f backend/BrownEvents.Api/Dockerfile -t ext150-legacy:local backend
python3 /tmp/ext150-m3-probes/probe.py
python3 /tmp/ext150-m3-probes/summarize.py
python3 /tmp/ext150-m3-probes/m2-regressions.py
git diff --check
```

The probe runner uses the captured `schema-only.sql` and the checked-in
fixture above, which is identical to the runner's local fixture copy. The
isolated runner generates a short-lived login and passes the connection
details through process environments. To reproduce the requests with a
different runner, restore both SQL files into a fresh verified fixture
database for each cold or primed case. Set `ConnectionStrings__DefaultConnection`
to the dedicated bridge endpoint and that database, pass it through the
environment, and run:

```sh
docker run --rm --name ext150-m3-legacy --network bridge -p 127.0.0.1::80 \
  -e ConnectionStrings__DefaultConnection -e TZ=UTC ext150-legacy:local
```

Set `LEGACY_URL` to the loopback URL reported by
`docker port ext150-m3-legacy 80/tcp`. Wait for
`GET /swagger/v1/swagger.json` before the first business request. Run each
mutation on its own fixture. Repeat after the priming GETs listed above.
Capture the follow-up GET on the same process and again after starting a
fresh process on that same committed fixture.

```sh
curl -si -H 'Content-Type: application/json' -X POST \
  "$LEGACY_URL/api/conferences/102/register" \
  -d '{"firstName":"Submitted","lastName":"Name","email":"shared@example.invalid"}'
curl -si "$LEGACY_URL/api/conferences/102/registrations"
curl -si "$LEGACY_URL/api/conferences/101/registrations"

curl -si -H 'Content-Type: application/json' -X PUT \
  "$LEGACY_URL/api/conferences/101" \
  -d '{"title":"Updated Conference A","startDate":"2026-12-10T09:00:00.123456","endDate":"2026-12-10T18:00:00.654321","status":"active"}'
curl -si "$LEGACY_URL/api/conferences/101"

curl -si -H 'Content-Type: application/json' -X PUT \
  "$LEGACY_URL/api/sessions/201" \
  -d '{"title":"Updated Session A","startTime":"2026-12-10T10:00:00.123456","endTime":"2026-12-10T11:00:00.654321","capacity":19,"speakerId":302,"roomId":402}'
curl -si "$LEGACY_URL/api/sessions/201"
curl -si -H 'Content-Type: application/json' -X PUT \
  "$LEGACY_URL/api/sessions/201" \
  -d '{"title":"Cleared Session A","startTime":"2026-12-10T10:00:00.123456","endTime":"2026-12-10T11:00:00.654321","capacity":19,"speakerId":null,"roomId":null}'
curl -si "$LEGACY_URL/api/sessions/201"
```

The regression runner invokes
`npm run test:integration -- --no-file-parallelism --disableConsoleIntercept`
from `backend-nest/` with the M2 provisioning endpoint. Run the following
baseline commands from that directory:

```sh
node --version
npm ci --cache /tmp/ext150-m3-npm-cache --no-audit --no-fund
env -u DATABASE_URL -u SHADOW_DATABASE_URL npm run prisma:generate
env -u DATABASE_URL -u SHADOW_DATABASE_URL npm run build
env -u DATABASE_URL -u SHADOW_DATABASE_URL npm run test:unit
```

Prisma generation and the TypeScript build passed. After adding the
endpoint, 76 unit tests and 71 integration tests passed. The latter total
includes all 55 M2 regressions and 16 sessions HTTP fixture variants.

## Sessions graph implementation and fixture coverage

The real Nest GET listener selects ordered root session IDs first. Only
nonempty roots execute a second SELECT in the same Prisma repeatable-read
transaction. The recursive statement binds one JSON array of root IDs.
Its ten directed edge forms cover both directions of the five foreign
keys, and recursive `UNION` visits each typed ID once. Six fixed
projection branches return one row per reachable entity. The five
timestamp fields reuse the M2 text projections and formatter.

After the transaction, request-local materialization indexes typed rows
and builds inverse collections. The encoder uses an explicit traversal
stack and emits null for identities already on the active path. It
expands the same entity again on a different branch. Both passes operate
on in-memory data and have no database access. Recursion is inside the
second SELECT. There are no SQL loops, timestamp round trips or retries
in the endpoint code. This establishes the one/two SELECT bound at the
code level. The repeatable-read transaction commands are housekeeping
and remain unmeasured.

| Fixture | Root count | Expected reachable entity rows | Nest HTTP oracle comparison |
| --- | ---: | ---: | --- |
| Known empty | 0 | 0 | Both insertion orders passed |
| Unknown | 0 | 0 | Both insertion orders passed |
| Roots 1 | 1 | 4 | Both insertion orders passed |
| Roots 10 | 10 | 21 | Both insertion orders passed |
| Roots 50 | 50 | 101 | Both insertion orders passed |
| Short chain | 1 | 13 | Both insertion orders passed |
| Deep chain | 1 | 25 | Both insertion orders passed |
| Dense component | 3 | 15 | Both insertion orders passed |

The oracle compares full JSON with positional roots and multiset inverse
collections. The fixtures cover shared speakers, rooms and attendees,
cross-conference registrations, repeated branches, optional null links
and a disconnected component. Independent PostgreSQL reads check all five
timestamp fields. The listener tests verify a committed update is visible
on a later request and exercise invalid path IDs. The encoder unit tests
round-trip escaped scalars, including NUL, and traverse a 16,000-node
chain ending in a cycle-null slot.

## Approved legacy serializer deviation

The first compatibility preflight on `chain-deep`, forward insertion,
made `GET /api/conferences/1/sessions` its first business request.
The verified legacy image returned HTTP 500 and zero response bytes.
System.Text.Json reported `JsonException` and the message
`A possible object cycle was detected. This can either be due to a cycle or if the object depth is larger than the maximum allowed depth of 32.`
The formatter path began
`$.data.Speaker.Sessions.Room.Sessions.Conference.Registrations.Attendee.Registrations`
and continued through three further conference and attendee branches.
The independent fixture
oracle has 36 object/array levels and all 25 reachable entities, with
cycle null slots already accounted for. Nest's full-graph comparison
passed through the real HTTP listener.

The human confirmed that the legacy 500 is a serializer implementation
limit. Nest must return HTTP 200 and the complete deterministic business
graph at this depth. The approved improvement is from an empty legacy
500 to a complete Nest 200. The exception applies to the verified
`chain-deep` fixture and the captured System.Text.Json diagnostic.
An unrelated legacy failure or shallow mismatch still blocks the gate.

- **Mode A** applies to `roots-0`, `unknown`, `roots-1`, `roots-10`,
  `roots-50`, `chain-short` and `dense`. Compare complete successful
  legacy and Nest HTTP responses. Normalize legacy proxy metadata,
  legacy root ordering and approved persisted timestamp formatting.
  Compare inverse collections as multisets, preserving membership,
  multiplicity and every cycle-null slot. Exact decoded scalar values
  and stored timestamp precision must agree.
- **Mode B** applies to `chain-deep`. Verify that the legacy empty 500
  carries the same serializer diagnostic. Verify the complete Nest
  HTTP 200 body directly against the fixture-derived oracle. The oracle
  follows foreign keys from explicit source rows and expands each branch
  with its own list of ancestors. It uses no production SQL, projector
  or encoder. The comparison checks exact ordered roots, every field
  and branch, direct and inverse links, repeated entities, cycle-null
  positions under the nested multiset rule, absent references, empty
  collections and all timestamp values. Whole-body equality also checks
  for extra data and truncation.

**Future M8 acceptance case.** Run both insertion variants of
`chain-deep` against the final deployed stack. Record the unchanged
reference's depth-limit 500 separately. Assert that Nest returns HTTP
200 and equals the complete graph oracle, including the terminal
session, repeated branches and retained null slots. Rerun the Mode A
fixtures to check that preserving deep graphs retains shallow parity.

The preflight used a fresh database restored from the captured legacy
DDL, checked the dedicated cluster over the host and Docker routes, and
cleaned up its database and login. Raw body, oracle JSON and legacy logs
remain in `/tmp/ext150-m3-legacy-preflight`. Reproduce locally from the
repository root after test compilation with:

```sh
python3 /tmp/ext150-m3-probes/legacy-graph-preflight.py
```

The local diagnostic requires a new artifact directory for a rerun.
Its SQL input comes from the fixture manifest; from `backend-nest/`,
emit it with `node dist-test/test/fixtures/graph-fixtures.js`. The
`chain-deep` entry's `forward` property contains the SQL to apply after
the legacy schema on a fresh fixture. Start the reference as above,
wait on Swagger readiness, then make the first business request with
`curl -si "$LEGACY_URL/api/conferences/1/sessions"`.

## Cold and warm measurement method

Both listener builds run in the same Linux Docker VM and bridge. Nest uses
Node 24.22.3 and the locked application dependencies. The measurement
image contains the compiled application and a diagnostics-channel
subscriber. The subscriber records row-array sizes, materialization time
and encoding time without changing the response or issuing SQL. The
legacy image uses the unchanged ASP.NET build.

The harness makes one new database clone per cold/warm pair from the
fixture's verified local template and starts one fresh backend per pair.
It logs executed statements only in those disposable databases. A unique
backend application name, database and logged PID identify the statements
between control-session markers. The client reads the complete body
before the end marker. A SELECT using an unrelated application name
inside each window verifies that attribution excludes that traffic.
Startup, readiness, fixture setup, replay and EXPLAIN are outside the
window. A separate replay of the captured SELECTs, including their bind
values, counts actual result rows. For Nest the replay also agrees with
array lengths read from the running service.

From `backend-nest/`, after the generation, build and test commands
above, create the disposable measurement image and run the matrix:

```sh
M3_RUNTIME_CONTEXT=$(mktemp -d /tmp/ext150-m3-runtime.XXXXXX)
mkdir -p "$M3_RUNTIME_CONTEXT/test/performance"
cp package.json package-lock.json "$M3_RUNTIME_CONTEXT/"
cp -R dist "$M3_RUNTIME_CONTEXT/"
cp test/performance/graph-diagnostics.mjs "$M3_RUNTIME_CONTEXT/test/performance/"
(
  cd "$M3_RUNTIME_CONTEXT"
  npm ci --omit=dev --ignore-scripts --offline --cache /tmp/ext150-m3-npm-cache --no-audit --no-fund
)
cat > "$M3_RUNTIME_CONTEXT/Dockerfile" <<'DOCKERFILE'
FROM node:24.22.3-bookworm-slim
WORKDIR /m3
COPY package.json package-lock.json ./
COPY node_modules ./node_modules
COPY dist ./dist
COPY test/performance/graph-diagnostics.mjs ./test/performance/graph-diagnostics.mjs
DOCKERFILE
docker build -t ext150-m3-nest:local "$M3_RUNTIME_CONTEXT"
python3 test/performance/measure-graphs.py --legacy-image ext150-legacy:local \
  --nest-image ext150-m3-nest:local --suite sessions --cold-trials 5 --warm-repeats 1 \
  --out /tmp/ext150-m3-matrix-v1
```

## Completed comparison and SQL matrix

**PASS for M3 review.** The run completed 160 fresh-process trials and
160 warm repeats. Each of eight fixtures ran in both insertion orders,
with five pairs per build and order. In Mode A, all 140 legacy responses
and their 140 Nest counterparts returned HTTP 200 and matched the
independent oracle and each other after normalization. In Mode B, all
20 Nest responses returned HTTP 200 and matched the complete graph
oracle. The Nest response bytes were identical across insertion orders,
processes and repeated requests for each fixture.

All 40 Nest empty or unknown requests executed one business SELECT.
All 120 nonempty Nest requests executed two. Every request used a single
PostgreSQL PID. Each Nest request independently logged one `BEGIN`,
one `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ` and one `COMMIT`.
Legacy emitted one `DISCARD ALL` per business SELECT, including in the
deep failure case. Those transaction and connection statements are
excluded from the business counts. No other housekeeping SQL appeared
in the measurement windows.

The deep legacy reference reproduced HTTP 500 with the verified
System.Text.Json diagnostic on all 20 exchanges, with zero response
bytes. Its failed responses executed 31 cold and one warm SELECT, with
35 cold and one warm result row in total. These are reference failure
observations. The table excludes them from successful-response latency
and payload comparisons.

### Counts, bytes and median timings

Paired values are cold / warm. Counts and bytes shown once were invariant
across the five pairs for that variant. Nest database rows are shown as
root query rows plus recursive graph rows where applicable. Latencies
cover the full HTTP response. The two in-process timings cover graph
materialization and JSON encoding, in milliseconds.

| Fixture | Order | Legacy SELECTs | Nest SELECTs | Legacy rows (total) | Nest database rows (root + graph) | Legacy bytes | Nest bytes | Legacy ms | Nest ms | Nest materialize ms | Nest encode ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| roots-0 | forward | 1 / 1 | 1 / 1 | 0 / 0 | 0 | 11 | 11 | 317.75 / 67.26 | 257.23 / 18.28 | 0.209 / 0.022 | 0.208 / 0.034 |
| roots-0 | reversed | 1 / 1 | 1 / 1 | 0 / 0 | 0 | 11 | 11 | 283.66 / 47.61 | 253.12 / 25.68 | 0.274 / 0.024 | 0.439 / 0.040 |
| unknown | forward | 1 / 1 | 1 / 1 | 0 / 0 | 0 | 11 | 11 | 348.72 / 30.83 | 291.27 / 21.53 | 0.202 / 0.031 | 0.206 / 0.048 |
| unknown | reversed | 1 / 1 | 1 / 1 | 0 / 0 | 0 | 11 | 11 | 359.94 / 54.94 | 272.97 / 19.35 | 0.200 / 0.021 | 0.292 / 0.034 |
| roots-1 | forward | 8 / 1 | 2 / 2 | 7 / 1 | 1 + 4 | 869 | 845 | 859.90 / 24.30 | 312.99 / 37.12 | 1.213 / 0.253 | 0.832 / 0.154 |
| roots-1 | reversed | 8 / 1 | 2 / 2 | 7 / 1 | 1 + 4 | 869 | 845 | 894.07 / 29.60 | 258.51 / 29.82 | 1.276 / 0.333 | 0.573 / 0.104 |
| roots-10 | forward | 24 / 1 | 2 / 2 | 51 / 10 | 10 + 21 | 304214 | 299286 | 1221.95 / 61.77 | 319.83 / 53.63 | 1.480 / 0.172 | 19.650 / 5.830 |
| roots-10 | reversed | 24 / 1 | 2 / 2 | 51 / 10 | 10 + 21 | 304214 | 299286 | 833.00 / 75.64 | 394.69 / 115.57 | 3.668 / 0.237 | 26.778 / 7.793 |
| roots-50 | forward | 104 / 1 | 2 / 2 | 251 / 50 | 50 + 101 | 8446646 | 8325558 | 2582.63 / 1046.23 | 1260.55 / 898.63 | 1.710 / 1.113 | 288.707 / 289.159 |
| roots-50 | reversed | 104 / 1 | 2 / 2 | 251 / 50 | 50 + 101 | 8446646 | 8325558 | 3176.24 / 1107.20 | 1422.67 / 1134.64 | 1.680 / 1.222 | 328.353 / 270.528 |
| chain-short | forward | 19 / 1 | 2 / 2 | 20 / 1 | 1 + 13 | 2764 | 2740 | 1128.00 / 66.45 | 289.44 / 34.81 | 1.340 / 0.165 | 0.685 / 0.150 |
| chain-short | reversed | 19 / 1 | 2 / 2 | 20 / 1 | 1 + 13 | 2764 | 2740 | 1015.57 / 37.07 | 431.31 / 30.13 | 1.262 / 0.169 | 0.628 / 0.295 |
| chain-deep | forward | HTTP 500 | 2 / 2 | — | 1 + 25 | — | 4708 | — | 276.45 / 32.20 | 1.473 / 0.196 | 0.737 / 0.289 |
| chain-deep | reversed | HTTP 500 | 2 / 2 | — | 1 + 25 | — | 4708 | — | 366.44 / 51.62 | 1.804 / 0.295 | 0.931 / 0.330 |
| dense | forward | 21 / 1 | 2 / 2 | 28 / 3 | 3 + 15 | 44074 | 43730 | 1404.61 / 42.91 | 265.61 / 37.85 | 1.382 / 0.266 | 4.100 / 2.759 |
| dense | reversed | 21 / 1 | 2 / 2 | 28 / 3 | 3 + 15 | 44074 | 43730 | 896.23 / 28.33 | 291.59 / 40.58 | 1.462 / 0.185 | 4.279 / 2.851 |

### Individual full-response latencies

Values within each cell are cold → warm in trial order. The approved
legacy depth failure has no successful-response baseline.

| Fixture | Order | Legacy cold → warm, ms by trial | Nest cold → warm, ms by trial |
| --- | --- | --- | --- |
| roots-0 | forward | 354.09→25.98, 285.28→67.26, 317.75→72.57, 320.65→73.26, 240.86→54.59 | 249.85→18.28, 257.23→17.14, 469.58→18.49, 244.10→19.36, 279.49→17.27 |
| roots-0 | reversed | 304.35→21.37, 283.66→30.35, 364.93→63.48, 261.34→47.61, 237.66→64.81 | 296.60→36.85, 253.12→25.68, 228.26→18.36, 238.56→20.24, 995.66→26.92 |
| unknown | forward | 591.32→40.55, 404.43→25.96, 265.09→30.83, 338.82→27.71, 348.72→32.78 | 258.63→54.92, 270.44→19.43, 326.35→20.08, 291.27→44.67, 1052.34→21.53 |
| unknown | reversed | 351.93→66.47, 292.99→149.26, 359.94→27.33, 388.90→54.94, 452.55→33.08 | 260.81→16.85, 238.02→22.84, 458.88→19.35, 295.18→16.09, 272.97→20.41 |
| roots-1 | forward | 981.54→21.96, 859.90→22.68, 817.64→32.41, 775.88→24.30, 1091.58→28.15 | 446.20→37.07, 312.99→33.08, 478.21→37.15, 251.35→37.12, 245.28→99.29 |
| roots-1 | reversed | 894.07→26.59, 704.44→28.37, 729.75→30.41, 1200.28→30.60, 929.63→29.60 | 233.76→25.99, 388.62→29.82, 260.39→30.45, 258.51→35.45, 249.92→29.25 |
| roots-10 | forward | 1406.08→58.68, 817.07→48.60, 1443.31→61.77, 1221.95→227.09, 1083.46→135.83 | 326.41→50.00, 319.83→53.63, 282.19→61.88, 386.59→79.85, 313.37→48.10 |
| roots-10 | reversed | 821.80→55.30, 1433.50→100.48, 833.00→73.41, 801.69→75.64, 1647.03→165.71 | 394.69→115.57, 485.71→171.12, 329.13→69.85, 345.53→58.04, 438.99→144.62 |
| roots-50 | forward | 2759.25→1447.87, 2006.99→852.01, 2582.63→1046.23, 2118.47→933.84, 2743.92→1215.79 | 1219.09→821.55, 1627.14→1065.83, 989.30→898.63, 1260.55→720.41, 2066.55→1294.49 |
| roots-50 | reversed | 3110.94→2000.73, 2622.93→1107.20, 3176.24→1404.40, 4247.14→1004.42, 3609.25→1047.45 | 1422.67→1142.95, 1499.64→949.58, 1059.30→1134.64, 999.84→734.35, 2534.99→1304.99 |
| chain-short | forward | 863.49→54.10, 3032.09→66.45, 2116.79→124.41, 1128.00→67.75, 786.47→31.39 | 474.05→35.39, 261.62→75.08, 289.44→34.81, 269.81→32.52, 318.34→27.57 |
| chain-short | reversed | 2170.35→119.04, 878.24→34.40, 899.65→16.70, 1877.69→467.15, 1015.57→37.07 | 284.59→29.20, 280.43→30.13, 1117.52→27.98, 662.44→35.22, 431.31→131.28 |
| chain-deep | forward | — | 290.62→40.81, 291.68→32.20, 269.43→30.68, 276.45→33.72, 258.89→28.77 |
| chain-deep | reversed | — | 407.42→37.58, 323.33→38.49, 519.23→74.57, 337.25→62.83, 366.44→51.62 |
| dense | forward | 1436.12→42.91, 1490.06→45.43, 1404.61→43.63, 1357.38→31.93, 882.42→30.70 | 363.38→220.78, 265.12→35.17, 234.19→37.85, 265.61→37.63, 272.56→43.74 |
| dense | reversed | 780.16→21.30, 2387.01→28.33, 922.50→27.16, 850.95→60.20, 896.23→40.71 | 380.34→52.27, 291.59→40.58, 245.22→49.83, 253.96→34.56, 998.44→35.85 |

### Individual Nest graph and encoding timings

Values within each cell are cold → warm in trial order.

| Fixture | Order | Nest materialize cold → warm, ms by trial | Nest encode cold → warm, ms by trial |
| --- | --- | --- | --- |
| roots-0 | forward | 0.482→0.021, 0.203→0.029, 0.188→0.022, 0.209→0.022, 0.219→0.022 | 0.326→0.034, 0.197→0.044, 0.197→0.035, 0.208→0.032, 0.208→0.033 |
| roots-0 | reversed | 0.287→0.028, 0.481→0.023, 0.191→0.170, 0.274→0.021, 0.203→0.024 | 2.088→0.044, 0.308→0.040, 0.192→0.042, 0.439→0.035, 3.053→0.038 |
| unknown | forward | 0.192→0.029, 0.202→0.031, 0.194→0.022, 0.292→0.033, 0.466→0.064 | 0.206→0.048, 0.202→0.049, 0.205→0.036, 0.291→0.077, 6.527→0.045 |
| unknown | reversed | 0.200→0.021, 0.195→0.023, 0.200→0.021, 0.373→0.021, 0.696→0.022 | 0.331→0.033, 0.388→0.037, 0.206→0.034, 0.212→0.033, 0.292→0.050 |
| roots-1 | forward | 1.850→0.388, 1.213→0.217, 3.545→0.113, 0.758→0.445, 1.142→0.253 | 0.832→0.154, 0.850→0.255, 1.946→0.092, 0.762→0.145, 0.526→1.162 |
| roots-1 | reversed | 1.276→0.208, 1.476→0.161, 0.940→0.333, 1.185→1.139, 2.199→0.644 | 0.492→0.091, 0.573→0.092, 0.478→0.134, 0.690→0.154, 1.142→0.104 |
| roots-10 | forward | 1.885→0.162, 1.337→0.172, 2.006→0.162, 1.099→1.287, 1.480→0.874 | 20.359→5.656, 19.734→5.830, 15.276→7.887, 19.650→6.252, 17.865→5.086 |
| roots-10 | reversed | 3.668→0.280, 30.001→0.163, 1.283→0.158, 1.450→0.237, 8.002→0.547 | 30.730→13.236, 55.725→6.495, 14.106→7.793, 20.129→7.046, 26.778→25.347 |
| roots-50 | forward | 1.710→1.113, 1.645→0.812, 1.660→1.282, 2.528→1.018, 17.825→4.883 | 251.923→289.159, 371.298→234.037, 261.340→368.698, 288.707→227.396, 504.981→399.347 |
| roots-50 | reversed | 1.630→0.963, 1.680→2.315, 1.704→1.174, 1.660→1.222, 4.185→3.487 | 245.848→270.528, 643.945→220.432, 328.353→321.187, 283.229→208.834, 793.281→575.465 |
| chain-short | forward | 1.574→0.159, 1.229→0.165, 1.536→0.168, 1.340→0.163, 1.292→0.241 | 0.706→1.935, 0.508→0.150, 0.896→0.137, 0.685→0.135, 0.530→0.189 |
| chain-short | reversed | 1.665→0.169, 1.230→0.159, 1.642→0.393, 1.262→0.167, 1.235→3.054 | 0.628→0.137, 0.504→0.408, 0.871→0.139, 0.696→0.295, 0.504→0.865 |
| chain-deep | forward | 1.473→0.235, 1.361→0.194, 1.703→0.196, 1.498→0.194, 1.317→0.241 | 0.770→0.289, 0.585→0.198, 0.737→0.201, 0.749→0.508, 0.567→0.492 |
| chain-deep | reversed | 2.110→0.202, 1.804→0.295, 3.629→0.298, 1.428→1.727, 1.502→0.282 | 0.771→0.200, 0.602→3.040, 1.413→0.288, 1.019→0.330, 0.931→0.959 |
| dense | forward | 1.624→0.267, 1.382→0.179, 1.311→0.234, 1.327→0.282, 4.196→0.266 | 7.703→2.983, 4.807→2.759, 3.629→1.701, 3.947→3.183, 4.100→2.242 |
| dense | reversed | 1.214→0.188, 1.462→0.178, 1.082→0.181, 1.619→0.263, 4.618→0.185 | 4.279→3.715, 3.840→0.919, 5.088→0.905, 3.483→2.851, 5.206→3.418 |

## Representative plans and observations

| Forward fixture | Root plan | Recursive rows | Work-table iterations | Recursive shared hits / reads | Root / recursive execution ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Deep chain | Bitmap index scan on `IX_sessions_ConferenceId` plus sort | 25 | 23 | 64 / 0 | 0.299 / 307.632 |
| Dense | Bitmap index scan on `IX_sessions_ConferenceId` plus sort | 15 | 10 | 38 / 0 | 0.401 / 86.815 |

Both recursive plans used a work-table scan and merge join. PostgreSQL
rescanned session and registration rows at each iteration, including rows
from the disconnected control component. Recursive reachability and the
projection joins kept the disconnected entities out of the results.
Neither captured plan spilled to temporary files. The plans were
captured outside the timed requests. They show why deeper graphs can
still cost more within a fixed SQL statement count.

The 50-root graph returned 151 database rows across both Nest SELECTs
and produced an 8,325,558-byte response. The 10-root graph returned 31
database rows and 299,286 bytes. At 50 roots, Nest median encoding ranged
from 270.528 to 328.353 ms across the two orders and phases. That growth
comes from expanding the required repeated branches. Payload size,
serialization work and peak memory remain workload-dependent. This run
did not measure peak memory or production concurrency.

BEVN-101's corresponding cold/warm legacy counts were 1/1, 8/1, 23/1
and 104/1 at 0, 1, 10 and 50 roots. Its candidate used one SELECT for
empty and seven for nonempty cases. M3 measured 1/1, 8/1, 24/1 and
104/1 for the unchanged reference on the new fixtures. With these
fixtures Nest used 1/1 for empty and 2/2 for nonempty, including the
deep chain. BEVN-101's 50-root payload was 791,260 bytes, much smaller
than the current shared-speaker-and-room fixture. The reported
latencies therefore compare builds within this run. Nest had a lower
cold median on every successful fixture and order. Warm latency was mixed.
[BEVN-101](../../../performance/bevn-101-investigation.md)

## Final verification

Node 24.22.3 and the locked dependency installation were verified.
Prisma generation, the TypeScript build, all 76 unit tests, all 55 M2
integration regressions, and all 16 M3 HTTP cases passed. The completed
matrix also passed a second scan of every raw body, comparing normalized
JSON with exact scalar types and values. Raw bodies, SQL statements,
row replay data, process logs and EXPLAIN plans remain outside Git in
`/tmp/ext150-m3-matrix-v1`. The harness removed its test databases and
temporary login, checked the pre-existing database inventory, and
restored the original dedicated PostgreSQL log settings.

The diff and whitespace were reviewed. HEAD remains at approved M2
`c1a700d364a5b4fe74850a711be185b93f52d7e5`, with the M3 changes
uncommitted for human approval.
