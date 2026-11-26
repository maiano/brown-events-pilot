# EXT-150 M5 — Writes, validation and transactions

## Baseline and scope

The initial worktree was clean on `EXT-150-nestjs-prisma-migration` at
`de5eb1d7d2ba213e647f64f97a9c0d927101d7c0`. Node was 24.22.3, npm 11.19.1,
Nest 12.4.0, and Prisma CLI, Client and pg adapter 7.10.1. M5 pinned
`class-validator` 0.14.4 and `class-transformer` 0.5.1.

The dedicated standalone `ext150-m2-pg` container ran PostgreSQL 14.24
(`140024`) with its exclusive volume and loopback port 55432. Its Unix
socket and the TCP provisioning connection reported cluster
`7711850390501732388` and postmaster epoch `1795555092.289777`. The
existing M2 guard verified those values, database ownership and fixture OID
before migration and cleanup. The fixture databases were created from
`template0`. The initial migration SHA-256 remained
`6a2c3543ad32b42d018b7a145badffb87f3127e3161dc1143d77523ff270a0c4`.
The React application, Compose, CI and the approved spec and plan stayed
out of the change. [Issue #7](https://github.com/maiano/brown-events-pilot/issues/7)
· [M5 plan](../plan.md#m5--writes-validation-and-transactions)

The independent review confirmed that the approved contract supersedes
the earlier accept-and-discard draft. Conference PUT rejects body `id`,
Session PUT rejects body `id` and `conferenceId`, and Session POST rejects
body `conferenceId`. Tests assert field-level rejection before lookup.
The approved M3 decision selects the cold registration response.
[Validation spec](../spec.md#3-request-validation-and-errors)
· [D04](../decisions.md#d04--validated-put-replacement)
· [M3 captures and decision](m3-graph-gate.md#human-decision-and-future-m5-acceptance)

## Routes and DTO fields

| Route | Required | Optional and nullable | Success |
| --- | --- | --- | --- |
| POST `/api/conferences` | `title`, `startDate`, `endDate` | `description`, `location`, `venue`, `maxAttendees`, `organizerName`, `website` | 201 Conference with empty collections. Omitted `status` defaults to `UPCOMING`. Supplied nonblank `status` retains its casing. |
| PUT `/api/conferences/{id}` | `title`, `startDate`, `endDate`, `status` | Same six nullable fields, cleared on omission or null | 200 Conference with populated sessions and registrations. Supplied status is uppercased. |
| POST `/api/speakers` | `firstName`, `lastName` | `bio`, `email` | 201 Speaker with `sessions: []`. |
| POST `/api/conferences/{id}/sessions` | `title`, `startTime`, `endTime`, `capacity` | `description`, `speakerId`, `roomId` | 201 `{"data": Session}` with stored scalar FKs and three null navigations. The URL supplies ownership. |
| PUT `/api/sessions/{id}` | Same four fields as Session POST | Same three nullable fields, cleared on omission or null | 200 Session with committed conference, speaker, room and inverse collections. Ownership stays fixed. |
| POST `/api/conferences/{id}/register` | `firstName`, `lastName`, `email` | Four accepted, discarded extras listed below | 201 Registration with stored attendee identity and server-generated ID, UTC timestamp and `CONFIRMED` status. |

The only registration extras are `phone`, `company`,
`dietaryRequirements` and `sessionId`. Both React forms were exercised,
including a selected session ID and null. They persist no extra columns
or links. The DTO checks the required names and email independently.
Every write uses explicit persistence fields.

The shared pipe checks original own keys before class transformation.
Unknown keys, including `__proto__`, `constructor` and inherited-method
names supplied as own JSON keys, get field errors. The pipe distinguishes
omission, null, wrong types, empty and whitespace-only required strings.
Nullable ordinary strings preserve their content. Email is checked as
submitted and stored with its original casing. Capacities and supplied
FK IDs require JSON numbers in the range 1 through 2147483647. Timestamp
ranges compare the normalized, truncated stored values. Structural
validation occurs before resource lookup. The shared string and email
validators reject embedded NUL and unpaired UTF-16 surrogates before
persistence. Valid pairs, Cyrillic, mixed scripts, combining marks and
intentional U+FFFD pass without rewriting. The existing Conference PUT
status rule still uppercases the input, and exact email identity is
preserved.

## HTTP and database errors

| HTTP | Code | Verified behavior |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Field and reason entries for invalid DTOs, unknown fields, malformed JSON or nonobject body (`body`), invalid path (`id`), and unknown optional FKs. Both raw `%` and `%FF` return the exact M4 ID error on all four write routes. |
| 404 | `NOT_FOUND` | Unknown GET and POST paths, unsupported PATCH and DELETE methods on known paths, and missing write targets or parents, including a parent deleted after lookup. |
| 409 | `DUPLICATE_REGISTRATION` | Existing conference and attendee pair. |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Unsupported media types and charsets, and malformed Content-Type parameters such as `application/json; bad`. |
| 500 | `INTERNAL_SERVER_ERROR` | Safe fixed response and a log entry containing only the fixed error code. The controlled URIError probe keeps submitted email and internal error text out of both. |

The singleton `APP_FILTER` handles Nest's fallback hooks and every
controller. Nest 12.4 mounts its router before `onModuleInit` and its
fallback error layer afterward. One Express error middleware normalizes
parser and route-decoding errors before the adapter can discard their
details. A path ID match requires the router diagnostic and an actually
undecodable captured segment. Express can attempt decoding before checking
the method. On an unmatched method, that diagnostic yields the same safe
404 as any other unmatched request. The common filter builds the approved
envelopes without reflecting fallback messages or parser input.

| Direct HTTP probe | Exact behavior asserted |
| --- | --- |
| Malformed JSON on matched or unmatched POST paths | `400 VALIDATION_ERROR` with `body contains malformed JSON` on `body`. |
| Empty fixed-length or chunked transport, JSON `null`, JSON array | `400 VALIDATION_ERROR` with `body must be a JSON object` on `body`. |
| Valid empty JSON object | `400 VALIDATION_ERROR` on the actual required DTO fields. |
| UTF-8 with a quoted charset and media parameter, UTF-16LE JSON | `201` with the submitted Unicode text. |
| Malformed UTF-8 bytes in a JSON string | `400 VALIDATION_ERROR` on `body` before the decoded replacement text reaches persistence. |
| Escaped high surrogate, low surrogate, or NUL in a persisted text field | `400 VALIDATION_ERROR` identifies the individual field on every write route. |

The adapter uses the parsed request's byte length to distinguish empty
chunked transport from `{}` and releases the captured bytes before the
controller runs. The rejection matrix compares complete envelopes and
independent before/after PostgreSQL snapshots of all six business tables
for each request. This checks inserts, replacements, and related rows
including attendee and registration state. The successful Unicode probe
round-trips through all six write routes and compares returned and stored
strings, including exact email and approved status handling.

A duplicate registration uses the targeted conflict clause. An empty
`RETURNING` result throws inside the transaction. Verified Prisma
`P2002` and `P2003` metadata maps only recognized constraint identities.
Actual parameterized raw SQL FK failures reported `P2010` with PostgreSQL
SQLSTATE `23503` in the adapter cause. The session speaker and room
constraint names identify the respective validation fields, and the
session and registration conference constraint names produce 404.
A registration-attendee FK or a unique constraint outside the approved
pair mapping stays generic. The normal exact-email uniqueness race is
handled by the SQL conflict clause and a separate lookup.

## Effective isolation and concurrent registration

The Prisma interactive transaction requests `ReadCommitted`. The
integration harness runs `SHOW transaction_isolation` on the actual
callback client and asserts `read committed`. It checks the same
`pg_backend_pid()` and `txid_current()` before and after attendee
insertion, and a different PID for the independent SQL observer. The
production handler contains no `SHOW` or test hooks.
In the final serial run, Case 1 kept PID/XID `179501/15957` and
`179502/15958` across attendee insertion. Both transaction clients
reported `read committed`, and the independent observer verified that
the losing insert waited on the winner.

The transaction checks the conference, then runs a bound
`INSERT … ON CONFLICT ("Email") DO NOTHING RETURNING …`. After a
conflict, a separate exact-email SELECT sees the committed winner under
READ COMMITTED and protects the selected identity with `FOR KEY SHARE`.
It retains stored names and email. The registration insert uses a database
identity, `CURRENT_TIMESTAMP AT TIME ZONE 'UTC'`, and
`ON CONFLICT ("ConferenceId", "AttendeeId") DO NOTHING RETURNING …`.
The write graph comes from the same transaction. The HTTP response is
released on successful commit. Rolling both statements back together
prevents an attendee from being left without its intended registration.

| Case | HTTP | Resolved transactions | Independent snapshot |
| --- | --- | --- | --- |
| 1. Same new email, same conference | 201 and structured 409 | One commit, one rollback. PostgreSQL showed the losing insert waiting on the winning transaction. | +1 attendee, +1 correctly linked registration. |
| 2. Same new email, different conferences | 201 and 201 | Two commits. The losing attendee insert waited, then reused the winner. | +1 attendee, +2 registrations with that attendee and both intended conferences. |
| 3. Different new emails and conferences | 201 and 201 | Two commits with independent backends. | +2 attendees, +2 registrations with the corresponding FK pairs. |
| 4. Forced failure after insert | Structured 500 | In-transaction read found the new attendee before the injected failure. The transaction rolled back. | Both full table snapshots stayed equal, and the new attendee was absent. |
| 5. Duplicate retry | Initial 201, then three structured 409s | Initial commit, three rollbacks. | The existing attendee and pair remained, with stored names unchanged. |
| 6A. Interactive timeout | Structured 500, then retry 201 | PostgreSQL reported no active transaction before the paused callback resumed. Prisma reported `P2028`. Retry committed. | No change after timeout, then exactly one attendee and one registration with the intended FKs. |
| 6B. Cancel blocked statement | Structured 500, then retry 201 | A disposable trigger blocked the actual registration INSERT on an advisory lock. PostgreSQL identified the blocking PID, `Lock/advisory` wait and INSERT. `pg_cancel_backend` returned true, and the observed transaction ended with `P2010` / `57014`. Retry committed. | No change after cancellation, then exactly one attendee and one registration with the intended FKs. |

Each case uses distinct fixture data and explicit nonpooled HTTP
connections. Cases 1–3 synchronize transaction starts immediately before
attendee insertion. The suites check unchanged existing rows, exact
counts and FK pairs using a verified independent PostgreSQL connection.
They emit `M5_REGISTRATION` records containing structured HTTP results,
before and after IDs and FK links, transaction outcomes and effective
isolation. The cancellation trigger and advisory lock are removed before
retry. The parent-deletion race also produced 404 with no new rows.

Cases 6A and 6B race readiness against the HTTP outcome and a four-second
deadline. Synchronization still uses transaction activity and lock state.
The Vitest abort signal cancels pending HTTP work when the test times out.
Cleanup is shared by `finally` and the test-finished hook, so resuming a
paused callback, releasing the advisory lock, restoring the spy and
removing the trigger do not depend on a successful HTTP response. The
rollback assertions still wait for PostgreSQL to end the transaction
before readback and retry.

The full run produced the following independent committed snapshots.
Counts are attendees and registrations. New registrations are listed as
`(registrationId, conferenceId, attendeeId)`. Sequence gaps reflect
conflicting or rolled-back insert attempts.

| Case | Before | After | New registration rows |
| --- | ---: | ---: | --- |
| 1 | 0, 0 | 1, 1 | `(1, 1, 2)` |
| 2 | 1, 1 | 2, 3 | `(3, 2, 3)`, `(4, 3, 3)` |
| 3 | 2, 3 | 4, 5 | `(5, 5, 5)`, `(6, 4, 6)` |
| 4 | 4, 5 | 4, 5 | None |
| 5, after setup | 5, 6 | 5, 6 | None |
| 6A timeout | 5, 6 | 5, 6 | None |
| 6A retry | 5, 6 | 6, 7 | `(11, 8, 13)` |
| 6B cancellation | 6, 7 | 6, 7 | None |
| 6B retry | 6, 7 | 7, 8 | `(13, 9, 15)` |
| Missing parent and deletion race | 7, 8 | 7, 8 | None |

## Immediate graph and timestamp evidence

Conference and Speaker creates expose empty collections. Session create
retains its scalar FKs in the `data` envelope and leaves immediate
navigations null, while its next GET exposes the linked graph. The
populated and cleared PUT results were compared against the M3 fixture,
an independent FK graph oracle populated from PostgreSQL, and subsequent
GETs. The PUTs preserve inverse membership, repeated branches and active
cycle nulls. The registration POST matches the M3 cold shape even after
prior GETs. Attendee 501 retains stored names, registration 601 reaches
conference 101 and its child graph, the new root appears once as a null
cycle, and the immediate root conference remains null. A separate fixture
reaches the destination conference from a historical branch. Its complete
graph comparison preserves branch-local repetition, members and null
counts. Subsequent GET exposes the full read graph.

| Stored fields | Immediate HTTP and independent SQL text |
| --- | --- |
| `startDate`, `startTime` | `2026-12-10T11:00:00.1234567+02:00` becomes SQL `2026-12-10 09:00:00.123456`, with the same microseconds in the offset-less HTTP value. |
| `endDate`, `endTime` | `2026-12-10T05:30:00.654321-03:30` becomes SQL `2026-12-10 09:00:00.654321`, with the same HTTP value through GET. |
| The four PUT timestamp fields | Values ending in `.000001` and `.123400` round-trip as `.000001` and `.1234` through SQL and both HTTP reads. Rejected timestamp and range replacements leave all joined values unchanged. |
| `registeredAt` | Independent SQL verifies the normal value against the PostgreSQL UTC clock. A test-only trigger pins the clock's fraction at `.123456` and confirms exact equality across SQL, POST and GET. |

The tests also cover date-only, omitted seconds, UTC, offsets, leap-day
and year rollover, trailing zeroes, seventh-digit truncation, the two
finite year boundaries and rejected historical sentinel literals.

## Reproduction and review

Use a temporary provisioner on the verified standalone server with
`CREATEDB`, `pg_monitor` and socket access for the fixture clients.
Supply the URL for `127.0.0.1:55432/ext150_m2c_test` in `WRITE_TEST_URL`
outside the repository. The guard creates and removes only the databases
recorded for that run. Disabling npm's update notifier keeps npm notices
out of the existing demo-seed test's stderr assertion. Run from the normal
repository layout so adoption can read `../docs/specs/EXT-150/evidence/schema-only.sql`
from `backend-nest`.

```sh
cd backend-nest
export npm_config_update_notifier=false
npm run prisma:generate
npm run build
npm run test:unit
DATABASE_URL="$WRITE_TEST_URL" npm run test:integration -- --no-file-parallelism --disableConsoleIntercept
cd ..
python3 -B -m unittest discover -s backend-nest/test/performance -p test_graph_comparator.py
git diff --check HEAD
```

To repeat only the four M5 suites after building and running the test
TypeScript compiler:

```sh
cd backend-nest
./node_modules/.bin/tsc -p tsconfig.test.json
DATABASE_URL="$WRITE_TEST_URL" ./node_modules/.bin/vitest run \
  dist-test/test/integration/{writes,registration,validation,write-timestamps}.test.js \
  --no-file-parallelism --disableConsoleIntercept
```

### Verification results

The first serial rerun passed 179 tests and failed one M4 assertion that
expected the framework's old fallback bodies. The updated assertion checks
the structured 404 and 400 while retaining the unrelated URIError 500
check. A focused run passed that assertion, the unmatched-method check and
both Case 6 tests. The focused selection intentionally skipped 81 other
cases in those three suites.

Prisma Client generation, TypeScript build, and Git whitespace checks
passed. The final unfiltered run used the legacy SQL fixture and covered
all 11 integration suites.

| Check | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Unit | 76 | 0 | 0 |
| M2 integration, including 11 adoption cases | 55 | 0 | 0 |
| M3 session graph integration | 16 | 0 | 0 |
| M4 read integration | 50 | 0 | 0 |
| M5 writes | 8 | 0 | 0 |
| M5 registration | 9 | 0 | 0 |
| M5 validation | 26 | 0 | 0 |
| M5 write timestamps | 16 | 0 | 0 |
| **Total integration** | **180** | **0** | **0** |
| Python benchmark comparator | 7 | 0 | 0 |

The final serial run created and removed 91 fixtures. Database names,
OIDs and run IDs matched. The final focused run also removed all three
of its fixtures. The independent before and after cluster inventories
matched, and the temporary provisioner was removed.

The PostgreSQL driver observed one business SELECT for the empty case and
two for the one-root and 50-root cases on each of the four list routes.
Both requests at each size met the ceiling, for 24 measured requests.
The M4 HTTP suite also passed its unrelated-error and malformed GET ID
assertions. This gate measured statement counts.

**Review status.** Ready for targeted re-review. The two major and two
minor findings are addressed. All changes are uncommitted and human
approval is pending.
Dense graphs retain the response-size and serialization cost measured in
M4. npm audit reported the same three high-severity entries on the
approved baseline and M5, all in the pinned Prisma dependency chain.
Dependency packaging remains an M7 concern.

### Files in the review

```text
backend-nest/package.json
backend-nest/package-lock.json
backend-nest/src/app.module.ts
backend-nest/src/common/http-error.filter.ts
backend-nest/src/common/path-id-decode-error.ts
backend-nest/src/common/request-validation.ts
backend-nest/src/common/write-response.ts
backend-nest/src/conferences/conference.dto.ts
backend-nest/src/conferences/conferences.controller.ts
backend-nest/src/conferences/conferences.module.ts
backend-nest/src/conferences/conferences.service.ts
backend-nest/src/graph/graph-loader.ts
backend-nest/src/graph/graph-projection.ts
backend-nest/src/graph/graph-response.ts
backend-nest/src/registrations/registration.dto.ts
backend-nest/src/registrations/registrations.module.ts
backend-nest/src/registrations/registrations.service.ts
backend-nest/src/sessions/session.dto.ts
backend-nest/src/sessions/sessions.controller.ts
backend-nest/src/sessions/sessions.module.ts
backend-nest/src/sessions/sessions.service.ts
backend-nest/src/speakers/speaker.dto.ts
backend-nest/src/speakers/speakers.controller.ts
backend-nest/src/speakers/speakers.module.ts
backend-nest/src/speakers/speakers.service.ts
backend-nest/test/integration/reads.test.ts
backend-nest/test/integration/registration.test.ts
backend-nest/test/integration/validation.test.ts
backend-nest/test/integration/write-timestamps.test.ts
backend-nest/test/integration/writes.test.ts
backend-nest/test/support/write-tests.ts
docs/devlog.md
docs/specs/EXT-150/evidence/m5-writes.md
```

The HTTP configuration is in `createApp` so the production entry point
and the integration listener use the same global filter, pipe, and
adapter middleware. The graph code exposes the existing load and encoding
operations for writes within an existing transaction. The module edits
provide the writer dependencies. The shared test helper keeps HTTP
connections, the existing fixture guard and test-only transaction
instrumentation consistent across the four new suites.
