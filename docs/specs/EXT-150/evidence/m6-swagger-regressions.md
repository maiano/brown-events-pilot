# EXT-150 M6 — Swagger and regression coverage

## Baseline and setup

M6 started on the clean `EXT-150-nestjs-prisma-migration` branch at
`da0cfb99f221b4fd9d1e2bc7da068476fe79f8a4`. Node 24.22.3, npm 11.19.1,
NestJS 12.4.0 and Prisma 7.10.1 matched the approved lockfile.
`@nestjs/swagger` **12.1.2** matches the exact approved pin and installs
Swagger UI 5.34.1. The direct test dependencies are Swagger Parser
13.1.0 and Ajv 8.20.0. npm added 16 lockfile entries and preserved all
pre-existing M5 resolved versions.
[Issue #7](https://github.com/maiano/brown-events-pilot/issues/7) · [Approved M6 plan](../plan.md#m6--swagger-and-regression-coverage)

`GET /swagger` and `GET /swagger/v1/swagger.json` returned 200 on the
compiled Nest entry point at `localhost:5000` with an unreachable
database URL and no seed. The PostgreSQL-backed suite checks both
endpoints on a separate Nest listener bound to a dynamically allocated
loopback port. It retrieves the stylesheet, bundle, standalone preset
and initializer using the URLs in the returned HTML. The public UI URL
returns HTML directly. The initializer uses the explicitly configured
JSON URL, and the implicit `/swagger-json` and `/swagger-yaml` URLs
return 404. A second compiled-entry-point smoke on port 5000 used a
fresh migrated database with the approved write fixture. Both curl
commands passed there as well. A business read returned the fixture's
conference IDs 101 and 102, confirming the listener and its database.

## HTTP and OpenAPI coverage matrix

Each row has an actual request and response assertion in the
same-named parameterized case of [api-contract.test.ts](../../../../backend-nest/test/integration/api-contract.test.ts).
[swagger.test.ts](../../../../backend-nest/test/integration/swagger.test.ts)
checks the corresponding OpenAPI operation, referenced schema, examples
and actual responses. The mounted Express router and the OpenAPI document
both contain exactly the seven paths and twelve explicit business
operations below. The Swagger UI, its assets and `/health` are
infrastructure.

| Swagger operation and HTTP integration case | Success | Errors | Request checks | Envelope / component | Example verified |
| --- | --- | --- | --- | --- | --- |
| GET `/api/conferences` | 200 | 500 | No body or ID | Conference array / `ConferenceList` | Fixture list, `[]` |
| POST `/api/conferences` | 201 | 400, 415, 500 | Required fields, null, allowlist, JSON media | Conference / `CreatedConference` | Empty sessions and registrations, generated ID |
| GET `/api/conferences/{id}` | 200 | 400, 404, 500 | Positive path ID | Conference / `Conference` | Full Conference A graph |
| PUT `/api/conferences/{id}` | 200 | 400, 404, 415, 500 | ID, required fields, null, allowlist, JSON media | Conference / `Conference` | Committed children and `ACTIVE` |
| GET `/api/conferences/{id}/sessions` | 200 | 400, 500 | Positive path ID | `{"data": Session[]}` / `SessionListEnvelope` | Populated, null-navigations, unknown parent `{"data":[]}` |
| POST `/api/conferences/{id}/sessions` | 201 | 400, 404, 415, 500 | ID, required fields, null, allowlist, JSON media, FK validity in M5 | `{"data": Session}` / `CreatedSessionEnvelope` | Persisted FK IDs with three null navigations |
| GET `/api/conferences/{id}/registrations` | 200 | 400, 500 | Positive path ID | Registration array / `RegistrationList` | Fixture registrations, unknown parent `[]` |
| POST `/api/conferences/{id}/register` | 201 | 400, 404, 409, 415, 500 | ID, required fields, null, allowlist, JSON media, duplicate pair | Registration / `CreatedRegistration` | Existing attendee, retained prior branch, one root cycle-null entry |
| GET `/api/sessions/{id}` | 200 | 400, 404, 500 | Positive path ID | Session / `SessionDetail` | Committed conference, speaker and room graph |
| PUT `/api/sessions/{id}` | 200 | 400, 404, 415, 500 | ID, required fields, null, allowlist, JSON media, FK validity in M5 | Session / `SessionDetail` | Reassigned links with repeated nested Session B, then cleared links |
| GET `/api/speakers` | 200 | 500 | No body or ID | Speaker array / `SpeakerList` | Fixture speaker graphs, `[]` |
| POST `/api/speakers` | 201 | 400, 415, 500 | Required fields, null, allowlist, JSON media | Speaker / `CreatedSpeaker` | Created speaker with empty sessions |

The shared safe 500 is exercised with a controlled provider failure
through the real HTTP listener. Explicit route probes also check
unimplemented registration DELETE, session enrollment, speaker update
and conference PATCH. All six write operations exercise missing
required fields, explicit nulls, server-owned keys, navigation
objects, unknown keys and unsupported media.

## Schemas, examples and BEVN-002 comparison

The emitted document is OpenAPI **3.1.0**. Swagger Parser 13.1.0
validated it with external resolution disabled and reported circular
references. Python `openapi-spec-validator` 0.7.2 independently passed
the same document. A reference walk resolved all 80 local component
references. Ajv applies JSON Schema 2020-12 to operation examples and
actual HTTP responses.
Comparing the emitted documents before and after review showed the
same paths, operations, schema references and examples. Only
`SessionDetail` and the three timestamp-bearing entity components
changed.
The six entity components require all scalar and navigation fields,
including fields whose values may be null. The graph follows component
references at each depth, allowing repeated entities on separate branches.

Singular navigations use `anyOf` with the entity reference and a
`type: "null"` schema. Inverse collections remain arrays and apply this
union to `items`. Tests validate real mixed arrays and explicit nulls
and reject a null collection, an incomplete entity, non-entity array
items, timestamp suffix drift and `lazyLoader`. Created-root refinements
enforce empty creation arrays, null immediate session navigations and a
null registration conference. The reused attendee example contains a
prior registration graph and one null for the new registration. The
first-time attendee example has a single null item.

The independent review found that `SessionDetail` refined only the
conference navigation. It inherited separate nullable speaker and room
fields from `Session`, so contradictory IDs and objects passed. One test
even accepted a non-null speaker ID with a null speaker. The corrected
`SessionDetail` composes two independent `anyOf` rules with the base
Session schema. Each rule requires a pair of nulls or an integer FK and
a complete referenced entity. The base schema supplies required fields
and the existing signed integer bounds.

| Session context | Emitted rule and tested cases |
| --- | --- |
| Session GET and PUT, conference session-list roots | Both links populated, both absent, speaker only, and room only all validated on live HTTP. The emitted schemas rejected each of the four individual contradictions and a case with both links contradictory. |
| Nested Session | The shared `Session` schema allows active-path nulls with non-null FKs. Real speaker and room branches reached a different conference, retained cycle-null items, and expanded the same Session on separate branches. |
| Immediate Session POST | The `data` object has three null navigations. Live POSTs passed with populated and null optional FKs. The schema rejected a populated conference, speaker or room. |

### Archived HTTP replay

The corrected document validated **356** archived Nest responses.
I matched route, fixture, insertion order, trial and phase to the
original manifests, verified byte counts and SHA-256 digests, and
used the emitted GET response schema for the recorded path and status.
The replay checked raw JSON for duplicate keys and preserved field
values, types and array items. The 160 Session list digests also
matched their M3 counterparts.

| Captures | Count | Fixtures and schema |
| --- | ---: | --- |
| Session lists, HTTP 200 | 160 | 0, 1, 10 and 50 roots, unknown parent, short chain, deep chain and dense, via `SessionListEnvelope` |
| Conference, registration and speaker lists, HTTP 200 | 180 | 60 each across 0, 1, 10 and 50 roots and deep chain, via the corresponding list schema |
| Populated Conference and Session details, HTTP 200 | 8 | Four each on deep chain, via `Conference` or `SessionDetail` |
| Missing Conference and Session details, HTTP 404 | 8 | Four each with an unknown ID, via `NotFound` |
| **Total** | **356** | **348 successful responses and 8 structured errors** |

The replay covered forward and reversed insertion with cold and warm
responses. A missing capture, identity or digest mismatch, or validation
error failed the replay.
[M4 capture manifests](m4-list-queries.md#reproduction)

### BEVN-002 comparison

BEVN-002 covered the same routes and named entity shapes, the two
`data` envelopes, path IDs and request and response examples. Its
OpenAPI 3.0 filters used a disjoint null-only `oneOf` branch for
singular and item schemas after finding that nullable reference wrappers
rejected real examples. OpenAPI 3.1 uses the native null type at those
same positions. Migration differences include the four POST responses
at 201, structured errors, a registration-specific 409, strict request
allowlists and required PUT replacements, and stored timestamp strings.
The legacy session example expanded the conference even for Session
POST. The migrated POST documents three null navigations while detail
and PUT examples show committed graphs. Legacy registration examples
expanded the conference. The migrated POST uses the canonical cold
response with a null root conference and the persisted attendee's
prior registration branch. The fixture-based examples compare against
the migrated listener after removing the generated registration clock
value from the comparison. The actual clock value still passes schema
validation and the separate M5 PostgreSQL precision test.
[BEVN-002 operation filter](../../../../backend/BrownEvents.Api/Swagger/ApiDocumentationOperationFilter.cs) · [BEVN-002 review](../../../devlog.md#bevn-002--api-documentation) · [M3 write captures](m3-graph-gate.md#legacy-probes) · [M5 write readback](m5-writes.md#immediate-graph-and-timestamp-evidence)

## Request fields

| Write | Required | Optional nullable | Other optional behavior |
| --- | --- | --- | --- |
| Conference POST | `title`, `startDate`, `endDate` | `description`, `location`, `venue`, `maxAttendees`, `organizerName`, `website` | `status` defaults to `UPCOMING` when omitted. Supplied casing is preserved. Null is invalid. |
| Conference PUT | `title`, `startDate`, `endDate`, `status` | Same six Conference fields, cleared on omission or null | Status uppercased |
| Session POST | `title`, `startTime`, `endTime`, `capacity` | `description`, `speakerId`, `roomId` | URL conference supplies ownership |
| Session PUT | Same four Session fields | Same three Session fields, cleared on omission or null | Existing conference stays fixed |
| Speaker POST | `firstName`, `lastName` | `bio`, `email` | — |
| Registration POST | `firstName`, `lastName`, `email` | — | `phone`, `company`, `dietaryRequirements`, `sessionId` are accepted and discarded regardless of their JSON type. Session enrollment is absent. |

The DTO schemas require JSON object bodies and reject additional
properties. Numeric fields use real JSON integers in 1 through
2,147,483,647, and path IDs use decimal digits in that range. Required
text is nonblank. Email is checked as submitted. Persisted strings
reject NUL and unpaired surrogates. The HTTP boundary applies calendar,
date range and referenced-row validation in addition to the schema.
[Approved validation and errors](../spec.md#3-request-validation-and-errors)

Timestamp inputs accept dates such as `2026-12-10` and finite ISO date-times
such as `2026-12-10T10:00` and `2026-12-10T11:00:00.1234567+02:00`.
Date-only means midnight, omitted seconds mean zero, and offset-less
values retain their calendar fields. Offset-bearing inputs convert to UTC.
The seventh fraction digit is truncated. The corresponding full response
example is `2026-12-10T09:00:00.123456`. All five timestamp fields use
offset-less persisted output with required seconds and up to six fraction
digits, trimming trailing zeroes. The original response pattern allowed
days 01–31 for every month. Its replacement enforces Gregorian month
lengths and the century leap-year rule in the public schema. Ajv
accepted 2024-02-29, 2000-02-29, 2026-02-28 and valid microseconds. It
rejected 2025-02-29, 2026-02-29, 1900-02-29, April 31, month 13, day 00,
offsets, overprecision and trailing fractional zeroes. A separate
check exercised 599,940 month-end values against a Gregorian calendar
calculation. The persisted pattern uses required seconds and an
offset-less wire shape. Input cross-field ranges still use M5 HTTP
validation.

The successful response schema is finite-only. `infinity` and
`-infinity` remain valid historical PostgreSQL values, preserved by
the storage and projection regressions. A disposable fixture with
both literals returned the existing safe structured HTTP 500, and
the PostgreSQL values stayed exact. Their public representation
remains subject to the approved adoption gate.
[Approved timestamp contract](../spec.md#7-datetime-wire-semantics-and-precision)

### Swagger pin correction

The initial M6 build used 12.1.3. Restoring 12.1.2 first reproduced five
`TS2353` errors because that release's `ApiSchemaOptions` lacks
`additionalProperties`. Swagger setup now closes each of the five
generated write DTO components with `additionalProperties: false`.
This preserves the public DTO allowlists and their field metadata
with the approved version. The lockfile was regenerated and installed
with `npm ci`.

## Errors

The generated error components require `statusCode`, `code` and
`message`. Validation also requires a nonempty `errors` array of
`field` and `message` objects. Exact example body comparisons exercise
invalid `id`, malformed JSON on `body`, missing `title`, missing
resources, duplicate registration, unsupported media and a controlled
unexpected failure.

| Status | Code | Component |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | `ValidationError` |
| 404 | `NOT_FOUND` | `NotFound` |
| 409 | `DUPLICATE_REGISTRATION` | `DuplicateRegistration` |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | `UnsupportedMediaType` |
| 500 | `INTERNAL_SERVER_ERROR` | `InternalServerError` |

Only registration carries the duplicate 409 for the same conference and
attendee. The write endpoints document 415. Public examples omit internal
error text, constraint names and stack traces.

## Seven legacy tests

| xUnit case | Vitest suite and retained behavior |
| --- | --- |
| Conference `GetAllAsync_ReturnsAllConferences` | Conference service invokes the get-all selector and projects two roots. |
| Conference `CreateAsync_PersistsConference` | Conference service binds the input, projects generated ID and title. The HTTP contract independently queries the committed PostgreSQL row. |
| Conference `UpdateAsync_ChangesTitle` | Conference service writes title and uppercase status for the selected ID, then projects the changed row. |
| Conference `UpdateAsync_ReturnsNull_WhenNotFound` | Conference service reports the structured 404 and skips graph loading. |
| Conference `GetSessionsAsync_ReturnsOnlyConferenceSessions` | Session suite invokes the conference-scoped selector and checks two roots and a nested third session from a different conference. |
| Session `UpdateAsync_ChangesSessionTitle` | Session service targets the selected row and projects the changed title, capacity and conference with inverse cycle. |
| Session `UpdateAsync_ReturnsNull_WhenNotFound` | Session service reports structured 404 before executing an update or loading the graph. |

[Conference Vitest suite](../../../../backend-nest/test/unit/conference.service.test.ts) · [Session Vitest suite](../../../../backend-nest/test/unit/session.service.test.ts)

## Regression coverage and reproduction

The unit suite ran 83 tests, including all seven ports in a separate
focused run. The corrected full run passed all 23 cases across the
two M6 integration suites, including the two new schema regressions.
They checked six operation-level request examples and all 63
response examples against the generated schemas. The existing
integration suites retain their assertions for schema and catalog
parity, seed repeatability and rollback, prepared adoption, graph
traversal and order, SQL statement ceilings, write validation and
persistence, registration concurrency and rollback, timeout and
cancellation, and the exact PostgreSQL timestamp transport.
[Spec §12](../spec.md#12-api-integration-and-performance-test-matrix)

| Suite | Passed |
| --- | ---: |
| Vitest unit | 83 |
| Seven named xUnit ports, focused run | 7 |
| M2 schema, database guards, adoption, seed and timestamps | 55 |
| M3 Session graph | 16 |
| M4 reads and SQL | 50 |
| M5 writes and SQL ceilings | 8 |
| M5 registration, including concurrency, timeout and cancellation | 9 |
| M5 write validation | 26 |
| M5 write timestamps | 16 |
| M6 HTTP contract | 14 |
| M6 Swagger | 9 |
| **Full integration suite** | **203** |
| Python graph comparator | 7 |

Prisma Client generation, the TypeScript build and whitespace checks
passed. The corrected full Vitest run covered all 13 integration files
with zero failures or skips.
The write suite retained its 24 requests checking the four list
statement ceilings at zero, one and 50 roots. The earlier approved
cold/warm benchmark results remain the performance baseline.
[M4 performance evidence](m4-list-queries.md#completion-and-reference-comparison)

The fixture guard verified the PostgreSQL 14.24 socket identity against
the loopback TCP endpoint, the dedicated Docker binding and exclusive
volume. It created databases from `template0`, recorded their name, OID
and owner, and checked them before cleanup. Lifecycle logs matched
94 create/remove pairs in each post-review full run and one each in
the focused timeout rerun and the supplemental HTTP smoke. The
independent PostgreSQL inventory matched all 98 pre-existing
database names, OIDs and owners before and after those runs.
The temporary provisioning roles were removed.

The first full run exposed two assertion mistakes in the new tests.
The asset matcher missed the CSS filename and the path parameter
assertion omitted its generated example. Correcting the expectations
left the HTTP behavior and existing tests intact. A subsequent full
Vitest run passed 201 tests and verified cleanup, but an edit to the
local launch script during execution caused a shell failure after
Vitest exited. A confirmation run using a stable wrapper covered all
201 cases. An execution gap of roughly 43 minutes tripped the existing
30-second timeout on the reversed 50-root sessions case. The exact
case passed again on fresh state with the same timeout and assertions.
The pre-review full rerun passed all 201 integration tests and
verified inventory and role cleanup.

The first post-review full run passed 202 of 203 tests. The existing
`sessions chain-deep reversed` case hit its 30-second timeout.
The exact case passed in 2.37 seconds on a fresh fixture, with the
other 49 cases in its file filtered out for diagnosis. The unchanged
full rerun passed all 203 tests in 251.59 seconds, with the same case
passing in 2.02 seconds. The timeout did not recur. Its precise cause
was unverified.

Use the dedicated standalone `ext150-m2-pg` PostgreSQL 14.24 server at
`127.0.0.1:55432` and a temporary provisioner with `CREATEDB`,
`pg_monitor` and local socket access. Set `CONTRACT_TEST_URL` outside
the repository to the URL for its `ext150_m2c_test` provisioning
database. Keep smoke runs and integration runs serial if comparing
cluster-wide inventories.

From `backend-nest`:

```sh
export npm_config_update_notifier=false
export VITEST_MAX_WORKERS=1
npm run prisma:generate
npm run build
npm run test:unit
DATABASE_URL="$CONTRACT_TEST_URL" npm run test:integration -- --no-file-parallelism --disableConsoleIntercept
```

The test script has a directory filter, so reproducing only the new
cases uses explicit compiled Vitest file paths after compilation:

```sh
./node_modules/.bin/tsc -p tsconfig.test.json
./node_modules/.bin/vitest run \
  dist-test/test/unit/conference.service.test.js \
  dist-test/test/unit/session.service.test.js
DATABASE_URL="$CONTRACT_TEST_URL" ./node_modules/.bin/vitest run \
  dist-test/test/integration/api-contract.test.js \
  dist-test/test/integration/swagger.test.js
```

For the Swagger smoke without a PostgreSQL connection, start the compiled
entry point from `backend-nest` on port 5000 when available. For the
fixture-backed variant, use the URL of a fresh migrated fixture owned by
the test provisioner. Confirm the fixture's identity first.

```sh
PORT=5000 DATABASE_URL=postgresql://127.0.0.1:1/swagger_no_database npm start
```

From a separate terminal:

```sh
curl -fsSL http://localhost:5000/swagger
curl -fsS http://localhost:5000/swagger/v1/swagger.json
```

From the repository root:

```sh
python3 -B -m unittest discover -s backend-nest/test/performance -p test_graph_comparator.py
git diff --check
```

## Remaining limitations

The server applies normalized input date ranges, input calendar
validity and FK existence checks. The OpenAPI descriptions document
those checks and the HTTP suite exercises them. The previously
approved historical sentinel handling remains subject to the
adoption gate. UI checks exercise the HTML and linked assets over HTTP.
Interactive browser behavior is outside that check.

npm audit identified the same three high-severity entries on the
approved M5 lockfile and M6, with matching advisory details. They
remain in the pinned Prisma dependency chain. No mandatory M6
coverage gap was identified.

**Review status.** The first independent review returned NOT READY.
The Session root and calendar schema corrections and the approved Swagger
pin are ready for targeted re-review. Human approval is pending.
