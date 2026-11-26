# EXT-150 M4 — Remaining reads

## Baseline and isolation

M4 started from the clean `EXT-150-nestjs-prisma-migration` branch at
`acc0b356a9bc84c280b9bc1c192f31c63895c5cc`. Node 24.22.3 and npm 11.19.1
installed the existing lockfile with `npm ci`. The reviewed initial migration
still has SHA-256 `6a2c3543ad32b42d018b7a145badffb87f3127e3161dc1143d77523ff270a0c4`.
The source of scope is
Issue #7 and the approved M4 plan. [Issue #7](https://github.com/maiano/brown-events-pilot/issues/7) · [Plan](../plan.md#m4--remaining-reads)

The dedicated standalone `ext150-m2-pg` container used PostgreSQL 14.24
(`140024`), the exclusive test volume and `127.0.0.1:55432`. The socket,
host TCP and Docker bridge checks identified cluster `7711850390501732388`
and postmaster epoch `1795555092.289777`. Each fixture began from
`template0` with the reviewed migration or captured legacy DDL. Each
measured pair used a fresh verified clone. Test runners checked identity,
OID and ownership before cleanup. The integration and measurement
runners use short-lived test logins.

## Route contracts and selectors

Paths below are GET operations. IDs bind as parameters. Each list
selector orders by `"Id"` in ascending numeric order. A nonempty selector
passes its typed roots to the same M3 recursive statement, which follows
both directions of the five foreign keys. The M3 projector and text
timestamp projections populate the request-local graph after loading.
The existing active-path encoder emits the route's required envelope.

| Path | Root selector in `public` | HTTP 200 response | Valid missing ID |
| --- | --- | --- | --- |
| `/api/conferences` | All `conferences` IDs | Conference array | — |
| `/api/conferences/{id}` | `conferences."Id" = $1` | Conference object | 404 `NOT_FOUND` |
| `/api/conferences/{id}/sessions` | `sessions."ConferenceId" = $1` | `{"data":[…]}` | 200 `{"data":[]}` |
| `/api/conferences/{id}/registrations` | `registrations."ConferenceId" = $1` | Registration array | 200 `[]` |
| `/api/sessions/{id}` | `sessions."Id" = $1` | Session object | 404 `NOT_FOUND` |
| `/api/speakers` | All `speakers` IDs | Speaker array | — |

Empty top-level lists return `[]`. Known parents with empty child lists
return the same shapes as unknown parents. The four parameterized routes
return `400` with `VALIDATION_ERROR`, the message `Request validation failed`
and the field error `{"field":"id","message":"id must be a positive signed 32-bit integer"}`
for invalid ID syntax. Valid missing detail responses contain
`{"statusCode":404,"code":"NOT_FOUND","message":"Resource not found"}`.
The Conferences controller delegates the registrations list to the
Registrations provider. [HTTP and graph specification](../spec.md#2-http-operations)

## Graph comparison, history and freshness

The independent oracle scans fixture FKs at each branch and assembles
expected output from test-owned rows. The strict comparator enforces
field presence, scalar types, membership, multiplicity, null counts and
positional root order. Nested collection order is normalized. Legacy
reference comparison additionally allows root reordering, drops
`lazyLoader`, and normalizes approved UTC timestamp suffixes. The Nest
comparison requires the exact stored-value timestamp strings throughout
the graph. The M3 integration tests independently check PostgreSQL
readback for the five timestamp fields.

The fixtures cover 0, 1, 10 and 50 roots in both insertion orders.
They exercise shared speakers, rooms and attendees, optional null links,
cross-conference traversal, inverse collections, repeated entities,
deep connected paths and exclusion of disconnected rows outside the
root set. The cross-route test runs detail before list and list before
detail on separate listeners and repeats sessions before and after
other reads. The freshness test commits a title change and links the
terminal session to speaker 900, making a previously separate component
reachable. It compares every subsequent response with the new fixture
state and repeats the reads on the same listener. On the deep fixture,
both detail routes expand 25 reachable rows from one root and omit the
separate six-entity component. The conference list has eight roots and
the speaker list two, so each includes both components by root membership.
This distinction verifies that each root predicate applies at the
entry point and leaves traversal intact.

## M3 minor findings

- The Python JSON parser now rejects duplicate keys at any depth.
  Canonical JSON equality distinguishes booleans from numbers and keeps
  all array occurrences and nulls. Seven comparator tests passed,
  covering both boolean/number pairs, duplicate keys, missing and extra
  fields, a wrong nested link, lost null and duplicate occurrences, and
  the permitted normalization and ordering rules. Representative M3
  reruns covered empty, 10-root and deep session fixtures in both
  orders on both backend images. Twenty responses matched the full
  oracle. Four legacy deep exchanges reproduced the approved depth
  32 diagnostic with HTTP 500 and empty bodies.
- `--suite legacy-write-probes` now runs the three original legacy
  probes from checked-in SQL and Python. The cold and primed variants
  retain immediate write captures, same-process and fresh-process GETs,
  and independent SQL snapshots. The session probe also repeats the
  optional-link clear. The first capture run produced all 46 HTTP body
  and SQL snapshot artifacts. They matched the approved M3 artifacts
  after excluding only the new registration's run-specific server
  timestamp. The first probe and integration inventory checks
  overlapped and each detected the other runner's disposable databases.
  The serial probe rerun completed all six scenarios and reproduced
  the same 46 artifacts, with 32 HTTP bodies and 14 SQL snapshots. It
  restored the dedicated server settings and verified its inventory
  at exit. [Approved M3 findings and captures](m3-graph-gate.md)

## Business SQL and measurement method

A selector with zero rows returns immediately after the transaction.
With a root, the loader runs one recursive SELECT with the root kind
and a JSON array of IDs bound as parameters. The recursive SQL computes
reachable typed IDs and returns each reachable row once. The transaction
commits before materialization and encoding. Neither pass has access
to a transaction or database client. This yields one business SELECT
for empty lists and missing details, two for populated lists and
present details, and zero for malformed IDs rejected by the ID pipe.

The SQL harness attributes executed statements across the entire
response by application name, database, PID and control markers. A
separate application executes an unrelated SELECT within each window
to check the attribution filter. Captured business SELECTs are replayed
with the logged bound values to count result rows. Nest diagnoses both
result-array sizes in process and the harness checks that they match
the replay. Each Nest measurement requires one PID and one ordered
`BEGIN`, `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ` and `COMMIT`.
Transaction and connection statements are reported outside the
business SELECT counts. Legacy uses its original EF behavior.

Both benchmark images run in the same Docker VM. The timer includes
complete response consumption. Each cold request is the first business
request on a new backend process. It is followed by one immediate warm
repeat on that process. Artifacts contain HTTP payloads, PostgreSQL
logs, backend logs, selected query plans, digests, result rows and
individual timings.

### Detail SQL verification

| Route | Fixture | Order | Build | Scheduled | Completed cold / warm | HTTP status | SELECTs | SQL result rows (by query) | Bytes | Median ms | Individual cold → warm ms |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | --- |
| conference | chain-deep | forward | nest | 1 | 1 / 1 | 200 / 200 | 2 / 2 | 1+25 / 1+25 | 4697 / 4697 | 322.59 / 33.87 | 322.59→33.87 |
| conference | chain-deep | reversed | nest | 1 | 1 / 1 | 200 / 200 | 2 / 2 | 1+25 / 1+25 | 4697 / 4697 | 443.79 / 43.82 | 443.79→43.82 |
| conference | unknown | forward | nest | 1 | 1 / 1 | 404 / 404 | 1 / 1 | 0 / 0 | 68 / 68 | 338.83 / 19.77 | 338.83→19.77 |
| conference | unknown | reversed | nest | 1 | 1 / 1 | 404 / 404 | 1 / 1 | 0 / 0 | 68 / 68 | 360.99 / 61.63 | 360.99→61.63 |
| session | chain-deep | forward | nest | 1 | 1 / 1 | 200 / 200 | 2 / 2 | 1+25 / 1+25 | 4697 / 4697 | 518.23 / 48.93 | 518.23→48.93 |
| session | chain-deep | reversed | nest | 1 | 1 / 1 | 200 / 200 | 2 / 2 | 1+25 / 1+25 | 4697 / 4697 | 307.81 / 40.78 | 307.81→40.78 |
| session | unknown | forward | nest | 1 | 1 / 1 | 404 / 404 | 1 / 1 | 0 / 0 | 68 / 68 | 249.64 / 21.20 | 249.64→21.20 |
| session | unknown | reversed | nest | 1 | 1 / 1 | 404 / 404 | 1 / 1 | 0 / 0 | 68 / 68 | 244.35 / 18.23 | 244.35→18.23 |

## List measurements

The baseline schedules five sessions pairs per fixture and insertion
order, and three for each of the other list routes. The four root counts
and two insertion orders give 112 pairs per backend before legacy
exclusions. The unchanged legacy startup filled a fresh empty conference
fixture with three demo conferences. Both empty-conference insertion
variants are excluded from legacy timing and parity, accounting for
six omitted pairs. Nest measures the actual empty databases.

The additional session fixtures are the M3 unknown-parent, short-chain,
deep-chain and dense cases. The deep-chain fixture also exercises the
other three list selectors as a separate measurement group. The full
matrix uses one warm repeat for each cold process.

Two deep legacy conference pairs were interrupted during validation.
The first detector failed on the diagnostic text and the second assumed
the exception path started with `Sessions` in both insertion orders.
Reverse insertion visits the registration branch first and reports a
`Registrations` path. Both runs logged the System.Text.Json maximum
depth of 32 and returned HTTP 500 with an empty body. The corrected
matcher recognizes either observed path and retains the original
sessions depth check. The continuation kept all completed groups and
retried the two interrupted pairs.

### Verified list ceilings

| GET list | Empty cold / warm | Nonempty cold / warm | Mandatory maximum empty / nonempty |
| --- | ---: | ---: | ---: |
| `/api/conferences` | 1 / 1 | 2 / 2 | 1 / 2 |
| `/api/conferences/{id}/sessions` | 1 / 1 | 2 / 2 | 1 / 2 |
| `/api/conferences/{id}/registrations` | 1 / 1 | 2 / 2 | 1 / 2 |
| `/api/speakers` | 1 / 1 | 2 / 2 | 1 / 2 |

The tables use cold / warm values and list individual pairs in trial
order. SQL rows show the root and graph SELECT sizes for Nest and the
total number of rows across business SELECTs for legacy. The individual
per-query counts remain in `trials.jsonl`. The legacy empty-conference
rows have zero scheduled observations.

### Baseline root-count matrix

| Route | Fixture | Order | Build | Scheduled | Completed cold / warm | HTTP status | SELECTs | SQL result rows | Bytes | Median ms | Individual cold → warm ms |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | --- |
| conferences | roots-0 | forward | legacy | 0 | 0 / 0 | — / — | — / — | — / — | — / — | — / — | — |
| conferences | roots-0 | forward | nest | 3 | 3 / 3 | 200 / 200 | 1 / 1 | 0 / 0 | 2 / 2 | 248.04 / 22.24 | 261.81→32.75, 248.04→22.24, 246.34→16.35 |
| conferences | roots-0 | reversed | legacy | 0 | 0 / 0 | — / — | — / — | — / — | — / — | — / — | — |
| conferences | roots-0 | reversed | nest | 3 | 3 / 3 | 200 / 200 | 1 / 1 | 0 / 0 | 2 / 2 | 247.96 / 18.97 | 245.59→16.87, 248.74→18.97, 247.96→20.03 |
| conferences | roots-1 | forward | legacy | 3 | 3 / 3 | 200 / 200 | 9 / 1 | 10 / 1 | 1331 / 1331 | 781.71 / 20.07 | 716.93→42.31, 781.71→17.98, 910.60→20.07 |
| conferences | roots-1 | forward | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 1+7 / 1+7 | 1307 / 1307 | 318.30 / 40.32 | 295.59→54.01, 471.50→40.32, 318.30→30.00 |
| conferences | roots-1 | reversed | legacy | 3 | 3 / 3 | 200 / 200 | 9 / 1 | 10 / 1 | 1331 / 1331 | 875.42 / 24.41 | 875.42→26.82, 813.96→17.89, 1220.12→24.41 |
| conferences | roots-1 | reversed | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 1+7 / 1+7 | 1307 / 1307 | 274.53 / 28.97 | 252.29→28.97, 274.53→27.77, 748.08→31.68 |
| conferences | roots-10 | forward | legacy | 3 | 3 / 3 | 200 / 200 | 27 / 1 | 24 / 10 | 12821 / 12821 | 776.01 / 28.00 | 856.84→28.00, 715.30→23.74, 776.01→40.52 |
| conferences | roots-10 | forward | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 10+18 / 10+18 | 12677 / 12677 | 331.04 / 44.12 | 464.33→49.05, 292.24→36.26, 331.04→44.12 |
| conferences | roots-10 | reversed | legacy | 3 | 3 / 3 | 200 / 200 | 27 / 1 | 24 / 10 | 12821 / 12821 | 960.99 / 68.53 | 933.61→68.53, 960.99→23.92, 2528.24→93.02 |
| conferences | roots-10 | reversed | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 10+18 / 10+18 | 12677 / 12677 | 337.04 / 39.16 | 337.04→43.68, 341.02→35.09, 332.51→39.16 |
| conferences | roots-50 | forward | legacy | 3 | 3 / 3 | 200 / 200 | 107 / 1 | 64 / 50 | 23941 / 23941 | 1353.95 / 28.36 | 1353.95→23.81, 3688.02→28.36, 1214.09→40.23 |
| conferences | roots-50 | forward | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 50+58 / 50+58 | 23797 / 23797 | 317.03 / 39.94 | 323.36→37.18, 303.87→39.94, 317.03→47.68 |
| conferences | roots-50 | reversed | legacy | 3 | 3 / 3 | 200 / 200 | 107 / 1 | 64 / 50 | 23941 / 23941 | 1463.01 / 23.60 | 1208.05→82.28, 1627.21→23.60, 1463.01→21.35 |
| conferences | roots-50 | reversed | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 50+58 / 50+58 | 23797 / 23797 | 346.27 / 42.82 | 346.27→42.82, 271.38→35.48, 681.04→194.89 |
| registrations | roots-0 | forward | legacy | 3 | 3 / 3 | 200 / 200 | 1 / 1 | 0 / 0 | 2 / 2 | 319.06 / 27.18 | 298.95→27.18, 411.16→54.35, 319.06→19.68 |
| registrations | roots-0 | forward | nest | 3 | 3 / 3 | 200 / 200 | 1 / 1 | 0 / 0 | 2 / 2 | 251.75 / 19.91 | 320.02→19.91, 233.73→18.08, 251.75→20.91 |
| registrations | roots-0 | reversed | legacy | 3 | 3 / 3 | 200 / 200 | 1 / 1 | 0 / 0 | 2 / 2 | 267.73 / 28.93 | 328.18→28.93, 225.48→322.84, 267.73→18.68 |
| registrations | roots-0 | reversed | nest | 3 | 3 / 3 | 200 / 200 | 1 / 1 | 0 / 0 | 2 / 2 | 488.73 / 24.58 | 629.71→199.59, 488.73→24.58, 338.88→18.19 |
| registrations | roots-1 | forward | legacy | 3 | 3 / 3 | 200 / 200 | 13 / 1 | 17 / 1 | 5897 / 5897 | 1538.40 / 61.05 | 792.56→61.05, 2573.39→75.97, 1538.40→22.82 |
| registrations | roots-1 | forward | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 1+10 / 1+10 | 5817 / 5817 | 552.00 / 51.71 | 786.84→554.91, 552.00→51.71, 544.83→39.20 |
| registrations | roots-1 | reversed | legacy | 3 | 3 / 3 | 200 / 200 | 13 / 1 | 17 / 1 | 5897 / 5897 | 1164.17 / 30.45 | 1292.15→30.45, 883.57→31.65, 1164.17→21.46 |
| registrations | roots-1 | reversed | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 1+10 / 1+10 | 5817 / 5817 | 369.17 / 36.47 | 369.17→35.39, 339.83→36.51, 652.47→36.47 |
| registrations | roots-10 | forward | legacy | 3 | 3 / 3 | 200 / 200 | 31 / 1 | 53 / 10 | 77021 / 77021 | 1135.06 / 49.51 | 1173.67→67.74, 1135.06→31.35, 997.20→49.51 |
| registrations | roots-10 | forward | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 10+28 / 10+28 | 76365 / 76365 | 443.22 / 46.21 | 909.87→38.00, 349.65→46.21, 443.22→58.08 |
| registrations | roots-10 | reversed | legacy | 3 | 3 / 3 | 200 / 200 | 31 / 1 | 53 / 10 | 77021 / 77021 | 1013.93 / 38.41 | 1013.93→38.41, 962.53→36.63, 1065.90→57.52 |
| registrations | roots-10 | reversed | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 10+28 / 10+28 | 76365 / 76365 | 371.85 / 59.16 | 320.67→65.89, 371.85→42.25, 505.98→59.16 |
| registrations | roots-50 | forward | legacy | 3 | 3 / 3 | 200 / 200 | 111 / 1 | 213 / 50 | 873741 / 873741 | 2312.24 / 252.59 | 2947.11→252.59, 2312.24→200.68, 2280.57→314.51 |
| registrations | roots-50 | forward | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 50+108 / 50+108 | 870525 / 870525 | 372.33 / 105.19 | 372.33→105.19, 403.79→105.16, 326.92→113.55 |
| registrations | roots-50 | reversed | legacy | 3 | 3 / 3 | 200 / 200 | 111 / 1 | 213 / 50 | 873741 / 873741 | 1096.94 / 168.03 | 1347.26→168.03, 1096.94→145.78, 1071.79→194.88 |
| registrations | roots-50 | reversed | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 50+108 / 50+108 | 870525 / 870525 | 490.23 / 134.36 | 627.14→134.36, 490.23→355.92, 300.13→125.56 |
| speakers | roots-0 | forward | legacy | 3 | 3 / 3 | 200 / 200 | 1 / 1 | 0 / 0 | 2 / 2 | 175.22 / 14.41 | 172.30→14.26, 175.22→14.41, 245.50→23.58 |
| speakers | roots-0 | forward | nest | 3 | 3 / 3 | 200 / 200 | 1 / 1 | 0 / 0 | 2 / 2 | 239.83 / 16.32 | 262.12→15.73, 239.83→16.32, 234.54→16.90 |
| speakers | roots-0 | reversed | legacy | 3 | 3 / 3 | 200 / 200 | 1 / 1 | 0 / 0 | 2 / 2 | 198.93 / 17.61 | 133.88→54.51, 199.46→17.61, 198.93→13.66 |
| speakers | roots-0 | reversed | nest | 3 | 3 / 3 | 200 / 200 | 1 / 1 | 0 / 0 | 2 / 2 | 498.37 / 17.70 | 498.37→20.14, 527.39→17.70, 318.99→16.16 |
| speakers | roots-1 | forward | legacy | 3 | 3 / 3 | 200 / 200 | 12 / 1 | 16 / 1 | 6915 / 6915 | 674.28 / 22.89 | 641.20→22.89, 674.28→16.98, 1095.22→91.09 |
| speakers | roots-1 | forward | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 1+10 / 1+10 | 6851 / 6851 | 305.50 / 29.50 | 305.50→31.11, 327.82→29.43, 270.20→29.50 |
| speakers | roots-1 | reversed | legacy | 3 | 3 / 3 | 200 / 200 | 12 / 1 | 16 / 1 | 6915 / 6915 | 721.56 / 22.32 | 887.07→19.39, 721.56→32.15, 721.15→22.32 |
| speakers | roots-1 | reversed | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 1+10 / 1+10 | 6851 / 6851 | 298.62 / 27.92 | 274.54→27.92, 298.62→27.50, 824.48→32.12 |
| speakers | roots-10 | forward | legacy | 3 | 3 / 3 | 200 / 200 | 21 / 1 | 25 / 10 | 8348 / 8348 | 775.38 / 17.95 | 1645.82→17.95, 775.38→13.84, 767.16→20.79 |
| speakers | roots-10 | forward | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 10+19 / 10+19 | 8212 / 8212 | 447.24 / 41.62 | 447.24→41.62, 297.56→31.34, 654.42→47.78 |
| speakers | roots-10 | reversed | legacy | 3 | 3 / 3 | 200 / 200 | 21 / 1 | 25 / 10 | 8348 / 8348 | 827.89 / 18.81 | 2379.60→30.71, 827.89→18.81, 714.41→16.53 |
| speakers | roots-10 | reversed | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 10+19 / 10+19 | 8212 / 8212 | 254.64 / 30.13 | 254.64→30.13, 276.94→29.24, 240.42→36.44 |
| speakers | roots-50 | forward | legacy | 3 | 3 / 3 | 200 / 200 | 61 / 1 | 65 / 50 | 14788 / 14788 | 1018.17 / 28.20 | 1018.17→41.92, 802.25→19.64, 2519.70→28.20 |
| speakers | roots-50 | forward | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 50+59 / 50+59 | 14332 / 14332 | 255.99 / 28.82 | 234.59→28.82, 255.99→28.81, 263.14→32.93 |
| speakers | roots-50 | reversed | legacy | 3 | 3 / 3 | 200 / 200 | 61 / 1 | 65 / 50 | 14788 / 14788 | 778.51 / 21.46 | 778.51→29.80, 914.17→17.64, 748.05→21.46 |
| speakers | roots-50 | reversed | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 50+59 / 50+59 | 14332 / 14332 | 259.05 / 33.75 | 259.29→33.75, 257.75→32.98, 259.05→34.32 |
| sessions | roots-0 | forward | legacy | 5 | 5 / 5 | 200 / 200 | 1 / 1 | 0 / 0 | 11 / 11 | 289.12 / 25.71 | 289.12→25.71, 246.63→70.71, 297.42→19.23, 502.78→21.08, 232.04→51.35 |
| sessions | roots-0 | forward | nest | 5 | 5 / 5 | 200 / 200 | 1 / 1 | 0 / 0 | 11 / 11 | 230.77 / 18.59 | 240.77→18.59, 295.66→17.98, 221.09→18.28, 230.77→19.87, 224.94→19.57 |
| sessions | roots-0 | reversed | legacy | 5 | 5 / 5 | 200 / 200 | 1 / 1 | 0 / 0 | 11 / 11 | 280.14 / 19.21 | 280.14→95.44, 255.85→17.69, 269.51→19.21, 453.33→18.89, 285.34→23.51 |
| sessions | roots-0 | reversed | nest | 5 | 5 / 5 | 200 / 200 | 1 / 1 | 0 / 0 | 11 / 11 | 457.73 / 22.67 | 794.00→22.67, 478.08→18.97, 353.11→62.03, 457.73→28.05, 263.36→18.00 |
| sessions | roots-1 | forward | legacy | 5 | 5 / 5 | 200 / 200 | 8 / 1 | 7 / 1 | 869 / 869 | 863.60 / 29.42 | 676.00→50.23, 907.43→26.45, 863.60→29.42, 722.63→79.12, 903.28→29.27 |
| sessions | roots-1 | forward | nest | 5 | 5 / 5 | 200 / 200 | 2 / 2 | 1+4 / 1+4 | 845 / 845 | 354.99 / 35.81 | 354.99→140.71, 364.98→26.96, 852.13→33.11, 264.02→35.81, 254.02→46.33 |
| sessions | roots-1 | reversed | legacy | 5 | 5 / 5 | 200 / 200 | 8 / 1 | 7 / 1 | 869 / 869 | 691.18 / 22.54 | 659.60→18.04, 1592.02→64.57, 624.27→22.54, 691.18→29.16, 1223.06→21.97 |
| sessions | roots-1 | reversed | nest | 5 | 5 / 5 | 200 / 200 | 2 / 2 | 1+4 / 1+4 | 845 / 845 | 503.83 / 35.52 | 273.27→27.29, 503.83→102.60, 1548.82→208.81, 303.65→35.52, 1036.35→31.73 |
| sessions | roots-10 | forward | legacy | 5 | 5 / 5 | 200 / 200 | 24 / 1 | 51 / 10 | 304214 / 304214 | 1091.48 / 78.96 | 796.30→124.25, 1440.79→48.93, 1166.61→103.42, 1091.48→71.20, 782.38→78.96 |
| sessions | roots-10 | forward | nest | 5 | 5 / 5 | 200 / 200 | 2 / 2 | 10+21 / 10+21 | 299286 / 299286 | 355.24 / 58.83 | 878.27→106.09, 311.02→53.62, 315.71→51.77, 355.24→58.83, 502.53→78.86 |
| sessions | roots-10 | reversed | legacy | 5 | 5 / 5 | 200 / 200 | 24 / 1 | 51 / 10 | 304214 / 304214 | 796.51 / 89.70 | 730.95→90.32, 2073.53→89.70, 916.23→160.60, 760.21→42.88, 796.51→56.56 |
| sessions | roots-10 | reversed | nest | 5 | 5 / 5 | 200 / 200 | 2 / 2 | 10+21 / 10+21 | 299286 / 299286 | 346.56 / 55.02 | 521.18→65.39, 353.16→53.07, 346.56→192.97, 298.74→54.30, 285.30→55.02 |
| sessions | roots-50 | forward | legacy | 5 | 5 / 5 | 200 / 200 | 104 / 1 | 251 / 50 | 8446646 / 8446646 | 2282.11 / 1608.62 | 2961.36→1638.85, 2281.27→1158.96, 2157.78→1608.62, 2282.11→1008.51, 4555.51→1619.81 |
| sessions | roots-50 | forward | nest | 5 | 5 / 5 | 200 / 200 | 2 / 2 | 50+101 / 50+101 | 8325558 / 8325558 | 1581.79 / 842.76 | 1034.10→842.76, 1717.56→1012.92, 1581.79→932.28, 1013.06→740.08, 2089.45→763.36 |
| sessions | roots-50 | reversed | legacy | 5 | 5 / 5 | 200 / 200 | 104 / 1 | 251 / 50 | 8446646 / 8446646 | 2327.70 / 1308.96 | 4534.07→1699.71, 2190.05→1308.96, 2151.10→992.48, 4434.06→2994.76, 2327.70→830.51 |
| sessions | roots-50 | reversed | nest | 5 | 5 / 5 | 200 / 200 | 2 / 2 | 50+101 / 50+101 | 8325558 / 8325558 | 1408.09 / 746.74 | 1408.09→647.74, 1724.72→2030.96, 1164.17→746.74, 871.57→702.55, 1552.69→932.76 |

### Additional graph fixtures

| Route | Fixture | Order | Build | Scheduled | Completed cold / warm | HTTP status | SELECTs | SQL result rows | Bytes | Median ms | Individual cold → warm ms |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | --- |
| conferences | chain-deep | forward | legacy | 3 | 3 / 3 | 500 / 500 | 31 / 1 | 42 / 8 | 0 / 0 | 831.34 / 41.68 | 831.34→53.04, 1031.77→41.68, 770.38→26.41 |
| conferences | chain-deep | forward | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 8+31 / 8+31 | 33877 / 33877 | 270.93 / 30.42 | 303.57→33.52, 270.93→30.42, 255.59→27.73 |
| conferences | chain-deep | reversed | legacy | 3 | 3 / 3 | 500 / 500 | 20 / 1 | 32 / 8 | 0 / 0 | 697.83 / 24.26 | 697.83→17.51, 691.09→24.26, 866.01→51.09 |
| conferences | chain-deep | reversed | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 8+31 / 8+31 | 33877 / 33877 | 276.15 / 43.09 | 406.17→43.09, 249.55→94.94, 276.15→31.79 |
| registrations | chain-deep | forward | legacy | 3 | 3 / 3 | 200 / 200 | 34 / 1 | 38 / 1 | 4723 / 4723 | 871.49 / 42.40 | 871.49→65.11, 1049.98→42.40, 820.54→35.05 |
| registrations | chain-deep | forward | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 1+25 / 1+25 | 4699 / 4699 | 278.37 / 35.72 | 289.15→34.75, 278.37→38.72, 265.46→35.72 |
| registrations | chain-deep | reversed | legacy | 3 | 3 / 3 | 200 / 200 | 34 / 1 | 38 / 1 | 4723 / 4723 | 818.13 / 34.62 | 869.22→40.76, 817.06→34.62, 818.13→27.79 |
| registrations | chain-deep | reversed | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 1+25 / 1+25 | 4699 / 4699 | 288.18 / 34.21 | 259.46→31.31, 292.25→34.21, 288.18→43.19 |
| speakers | chain-deep | forward | legacy | 3 | 3 / 3 | 500 / 500 | 39 / 1 | 44 / 2 | 0 / 0 | 811.69 / 49.39 | 811.69→52.11, 892.95→29.94, 764.58→49.39 |
| speakers | chain-deep | forward | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 2+31 / 2+31 | 5689 / 5689 | 251.62 / 34.40 | 360.09→96.84, 251.31→34.40, 251.62→29.65 |
| speakers | chain-deep | reversed | legacy | 3 | 3 / 3 | 500 / 500 | 28 / 1 | 34 / 2 | 0 / 0 | 718.07 / 20.78 | 718.07→19.56, 717.62→27.54, 1059.17→20.78 |
| speakers | chain-deep | reversed | nest | 3 | 3 / 3 | 200 / 200 | 2 / 2 | 2+31 / 2+31 | 5689 / 5689 | 246.96 / 30.72 | 246.96→42.00, 240.33→30.47, 270.20→30.72 |
| sessions | unknown | forward | legacy | 5 | 5 / 5 | 200 / 200 | 1 / 1 | 0 / 0 | 11 / 11 | 392.07 / 27.73 | 518.90→27.91, 298.17→77.59, 328.30→27.73, 616.47→24.67, 392.07→25.03 |
| sessions | unknown | forward | nest | 5 | 5 / 5 | 200 / 200 | 1 / 1 | 0 / 0 | 11 / 11 | 272.08 / 20.13 | 384.22→19.02, 724.41→20.13, 272.08→88.89, 241.63→18.19, 254.89→22.18 |
| sessions | unknown | reversed | legacy | 5 | 5 / 5 | 200 / 200 | 1 / 1 | 0 / 0 | 11 / 11 | 339.80 / 34.06 | 318.51→19.96, 339.80→24.37, 378.52→34.06, 432.68→86.14, 302.70→50.04 |
| sessions | unknown | reversed | nest | 5 | 5 / 5 | 200 / 200 | 1 / 1 | 0 / 0 | 11 / 11 | 276.17 / 22.15 | 273.68→17.93, 276.17→18.88, 282.57→22.15, 292.29→30.56, 268.26→23.74 |
| sessions | chain-short | forward | legacy | 5 | 5 / 5 | 200 / 200 | 19 / 1 | 20 / 1 | 2764 / 2764 | 1063.34 / 59.39 | 1063.34→64.44, 1426.27→97.75, 2293.91→54.44, 804.78→51.29, 868.65→59.39 |
| sessions | chain-short | forward | nest | 5 | 5 / 5 | 200 / 200 | 2 / 2 | 1+13 / 1+13 | 2740 / 2740 | 316.85 / 33.72 | 454.67→139.77, 349.76→29.93, 289.73→68.17, 316.85→29.86, 252.36→33.72 |
| sessions | chain-short | reversed | legacy | 5 | 5 / 5 | 200 / 200 | 19 / 1 | 20 / 1 | 2764 / 2764 | 761.78 / 23.01 | 740.82→20.76, 1009.62→56.70, 671.21→22.07, 761.78→24.50, 827.82→23.01 |
| sessions | chain-short | reversed | nest | 5 | 5 / 5 | 200 / 200 | 2 / 2 | 1+13 / 1+13 | 2740 / 2740 | 297.60 / 27.76 | 679.77→27.76, 297.60→30.63, 433.77→35.06, 270.95→26.86, 254.39→26.34 |
| sessions | chain-deep | forward | legacy | 5 | 5 / 5 | 500 / 500 | 31 / 1 | 35 / 1 | 0 / 0 | 827.76 / 30.52 | 856.91→30.52, 809.43→32.74, 854.88→37.53, 827.76→23.93, 801.63→23.06 |
| sessions | chain-deep | forward | nest | 5 | 5 / 5 | 200 / 200 | 2 / 2 | 1+25 / 1+25 | 4708 / 4708 | 241.71 / 32.38 | 237.97→29.46, 237.31→29.69, 241.71→32.38, 361.33→55.94, 332.28→36.03 |
| sessions | chain-deep | reversed | legacy | 5 | 5 / 5 | 500 / 500 | 31 / 1 | 35 / 1 | 0 / 0 | 1244.72 / 24.26 | 1681.91→23.26, 825.58→20.47, 1244.72→27.16, 1172.42→25.18, 1772.25→24.26 |
| sessions | chain-deep | reversed | nest | 5 | 5 / 5 | 200 / 200 | 2 / 2 | 1+25 / 1+25 | 4708 / 4708 | 426.92 / 33.80 | 468.11→392.81, 258.99→31.71, 550.99→53.58, 358.23→30.22, 426.92→33.80 |
| sessions | dense | forward | legacy | 5 | 5 / 5 | 200 / 200 | 21 / 1 | 28 / 3 | 44074 / 44074 | 872.96 / 29.64 | 762.57→49.69, 1096.27→29.64, 747.82→24.46, 872.96→30.14, 1060.54→25.12 |
| sessions | dense | forward | nest | 5 | 5 / 5 | 200 / 200 | 2 / 2 | 3+15 / 3+15 | 43730 / 43730 | 287.24 / 34.80 | 287.24→33.22, 318.02→35.63, 282.51→33.19, 329.99→34.80, 261.84→41.69 |
| sessions | dense | reversed | legacy | 5 | 5 / 5 | 200 / 200 | 21 / 1 | 28 / 3 | 44074 / 44074 | 1151.87 / 93.17 | 871.83→24.63, 1151.87→148.00, 1334.24→109.06, 1713.39→93.17, 825.91→21.28 |
| sessions | dense | reversed | nest | 5 | 5 / 5 | 200 / 200 | 2 / 2 | 3+15 / 3+15 | 43730 / 43730 | 576.22 / 32.85 | 576.22→38.32, 609.15→31.96, 266.52→49.16, 239.92→31.20, 717.48→32.85 |

### Completion and reference comparison

| Route | Baseline pairs Nest / legacy | Additional pairs Nest / legacy | Total pairs Nest / legacy |
| --- | ---: | ---: | ---: |
| Sessions | 40 / 40 | 40 / 40 | 80 / 80 |
| Conferences | 24 / 18 | 6 / 6 | 30 / 24 |
| Registrations | 24 / 24 | 6 / 6 | 30 / 30 |
| Speakers | 24 / 24 | 6 / 6 | 30 / 30 |
| **Total** | **112 / 106** | **58 / 58** | **170 / 164** |

All 334 scheduled pairs completed, for 668 accepted exchanges. The two
interrupted diagnostic attempts are outside the accepted counts. The
combined report checks the expected count for every endpoint, fixture,
insertion order, backend and phase. All 340 Nest exchanges returned
HTTP 200 and matched the fixture oracle. For legacy, 284 HTTP 200
exchanges matched both the oracle and their Nest equivalents after
normalization. The other 44 legacy exchanges reproduced the verified
depth-32 failure on deep sessions, conferences and speakers. The deep
registration response matched on both backends. Both detail routes
passed the separate eight-pair Nest SQL check.

Every Nest list exchange used one PID and exactly the three logged
transaction commands. The 76 empty exchanges used one business SELECT.
The 264 nonempty exchanges used two. Both SELECTs completed before
`COMMIT` and the in-process diagnostic recorded their row counts.
Legacy's housekeeping in the measured windows was `DISCARD ALL`.
All 320 list exchanges from the M3 sessions matrix reproduced the
approved raw body digests and per-statement result-row counts.

### Latency and resource observations

The optional BEVN-101 sessions latency targets were met in these runs.
At 10 roots, Nest medians were 67% and 56% lower cold and 25% and 39%
lower warm, in forward and reversed order. At 50 roots, Nest was 31%
and 40% lower cold and 48% and 43% lower warm. The separate list medians
show higher Nest warm times on some fixtures, including the 50-root
conference and speaker lists. Those measurements compare complete HTTP
bodies within the verified local Docker environment. [BEVN-101](../../../performance/bevn-101-investigation.md)

The 50-session Nest fixture returned 151 database rows across both
SELECTs and an 8,325,558-byte body. Its encoding median was 287 ms cold
and 217 ms warm across insertion orders. The 50-registration fixture
returned 158 database rows and an 870,525-byte body. Recursive SQL can
scan edges in disconnected components while excluding them from results.
Repeated branches can increase response bytes, serialization time and
peak memory even at a fixed SELECT count. Peak memory, concurrent
load and production latency were outside this measurement. [TD-005](../../../tech-debt-audit.md)

## Reproduction

Use the dedicated PostgreSQL test service and run the test and
measurement commands serially. Supply `GRAPH_TEST_URL` via a short-lived
login with `CREATEDB` and `pg_monitor`, targeting
`127.0.0.1:55432/ext150_m2c_test` with no application query parameters.
Keep the URL in the environment. Use a new artifact directory outside Git.

From the repository root:

```sh
git status --short --branch
git rev-parse HEAD
docker build -f backend/BrownEvents.Api/Dockerfile -t ext150-legacy:local backend
cd backend-nest
ARTIFACT_DIR=$(mktemp -d /tmp/ext150-m4-artifacts.XXXXXX)
EXT150_NPM_CACHE=$(mktemp -d /tmp/ext150-m4-npm-cache.XXXXXX)
npm ci --cache "$EXT150_NPM_CACHE" --no-audit --no-fund
env -u DATABASE_URL -u SHADOW_DATABASE_URL npm run prisma:generate
env -u DATABASE_URL -u SHADOW_DATABASE_URL npm run build
env -u DATABASE_URL -u SHADOW_DATABASE_URL npm run test:unit
DATABASE_URL="$GRAPH_TEST_URL" npm run test:integration -- --no-file-parallelism --disableConsoleIntercept
python3 -B -m unittest discover -s test/performance
```

Build `ext150-m4-nest:local` with the [M3 runtime image recipe](m3-graph-gate.md#cold-and-warm-measurement-method)
using the current `dist` and diagnostics preload and the same npm cache.
From `backend-nest`, run:

```sh
python3 -B test/performance/measure-graphs.py --legacy-image ext150-legacy:local \
  --suite legacy-write-probes --out "$ARTIFACT_DIR/legacy-write-probes"
python3 -B test/performance/measure-graphs.py --legacy-image ext150-legacy:local \
  --nest-image ext150-m4-nest:local --suite all-lists \
  --sessions-cold-trials 5 --cold-trials 3 --warm-repeats 1 --out "$ARTIFACT_DIR/m4"
python3 -B test/performance/measure-graphs.py --legacy-image ext150-legacy:local \
  --nest-image ext150-m4-nest:local --suite read-details \
  --cold-trials 1 --warm-repeats 1 --out "$ARTIFACT_DIR/m4-details"
git diff --check
```

The experiment has separate raw artifacts under
`/tmp/ext150-m4-matrix-v1`, `/tmp/ext150-m4-conference-deep-v1`,
`/tmp/ext150-m4-conference-deep-reversed-v1` and
`/tmp/ext150-m4-remaining-v1`. The latter three used `--route`,
`--case` and `--variant` to continue completed groups selectively.
The consolidated `/tmp/ext150-m4-verified-matrix` includes the full
schedule and all accepted observations with original artifact paths.
Details are in `/tmp/ext150-m4-details-v1` and the serial probes in
`/tmp/ext150-m4-probes-v2`. Each full invocation produces `schedule.json`
and `trials.jsonl`. The latency tables take the median of `elapsedMs`
within each route, fixture, order, backend and phase.

## Independent review findings

NestJS 12.4.0 uses Express 5.3.0 and router 2.3.0. The router calls
`decodeURIComponent` during route matching. Invalid percent encoding
throws a `URIError` with status `400` and the raw segment in the message.
This occurs before a controller, `PathIdPipe`, or the controller-scoped
`HttpErrorFilter` runs. Nest's Express adapter normally maps that error
to a generic `BadRequestException` in the fallback exception handler.

The app registers Express error middleware after the controller routes
and before Nest's fallback handlers. It matches only the router's decode
error for the raw `id` segment on the four GET routes and forwards the
same `BadRequestException` that `PathIdPipe` creates. Other errors follow
the existing handler. Decoded ID validation still uses the same syntax
and range checks.

The regression suite uses `node:http` with an explicit raw request path.
Each route below checks `%`, `%FF`, `abc`, `0`, and `2147483648` against
the same exact HTTP `400` response, including the JSON field types. The
suite also sends `%FF` in an absolute-form request target on each route
and retains the `junk`, `-1`, `1e2`, `1.5`, and `%201` checks.

| GET route | Valid encoded ID `%3900` | Missing ID `2147483647` |
| --- | --- | --- |
| `/api/conferences/{id}` | `200` Conference object | Structured `404 NOT_FOUND` |
| `/api/conferences/{id}/sessions` | `200` populated `data` array | `200 {"data":[]}` |
| `/api/conferences/{id}/registrations` | `200` populated Registration array | `200 []` |
| `/api/sessions/{id}` | `200` Session object | Structured `404 NOT_FOUND` |

```json
{
  "statusCode": 400,
  "code": "VALIDATION_ERROR",
  "message": "Request validation failed",
  "errors": [{ "field": "id", "message": "id must be a positive signed 32-bit integer" }]
}
```

The suite also checks the existing `404` envelope on unknown paths
containing invalid encoding, the existing generic `400` for a non-GET
decode error and for malformed JSON on a matching GET path, and the
generic structured `500 INTERNAL_SERVER_ERROR` for an internal `URIError`.
The route-order test now describes history independence across two Nest
listeners with different request orders. The benchmark still records
fresh-process cold/warm pairs separately.

The four-route HTTP regression closes the MAJOR error-contract finding.
The test rename closes the MINOR finding about the route-order test.

## Validation results and remaining risks

Prisma Client 7.10.1 generation and the TypeScript build passed.
Vitest passed all 76 unit tests. The seven Python comparator tests
passed. The final serial integration run exited successfully with
121 tests passed across seven files, including 55 M2 regressions,
16 M3 graph cases and 50 M4 cases. It created and removed 87
disposable databases with matching names and recorded OIDs.
The end-of-run database inventory guard passed.

A focused rerun on the fixed build covered `roots-0` and `roots-1`
on all four lists, one cold/warm pair per route and fixture. All 16
exchanges matched the accepted M4 response digests, SQL result-row
counts and transaction boundaries. Each empty request used one business
SELECT and each populated request used two. The compiled graph loader,
encoder and timestamp modules matched the independently reviewed build
byte for byte. PostgreSQL log settings were restored after the run.

The completed list and detail measurements passed all Nest SQL and
graph assertions. The tracked legacy probe reproduction completed
and passed its inventory check. The diff and whitespace were
reviewed. No blocker, major or minor implementation finding remains.
M4 is ready for human review on the uncommitted worktree.
