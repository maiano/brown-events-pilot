# EXT-150 migration specification

**Status.** Final specification approved by human review. [Decisions D01–D10](decisions.md) are the approved behavioral basis. Acceptance checks describe future verification.

## 1. Scope and non-goals

Replace the ASP.NET Core 6 and EF Core 6 backend with TypeScript, NestJS and Prisma. Retain PostgreSQL, the React/Vite application, and all 12 business operations. Preserve the demo dataset, Swagger, Docker Compose startup and CI build/test coverage. Preserve local browser access to the API at `http://localhost:5000`, the frontend at `http://localhost:5173`, and existing container routing. Existing frontend error handling displays response text, including a JSON error body. [Issue #7](https://github.com/maiano/brown-events-pilot/issues/7) · [Architecture and consumers](../../architecture.md#4-frontend-architecture) · [Fetch wrapper](../../../frontend/src/api.js#L1) · [Compose](../../../docker-compose.yml)

Session enrollment, capacity enforcement for registration, waitlists, email delivery, authentication, registration deletion, pagination of the existing arrays, and changes to React behavior are outside this migration. The unused registration DELETE helper has no matching legacy route. [Architecture](../../architecture.md#7-http-communication-and-endpoint-traces) · [Audit appendix](../../tech-debt-audit.md#7-appendix-candidates-removed-from-confirmed-findings)

## 2. HTTP operations

The contract uses JSON and camelCase resource fields. No operation requires a query parameter. Create success returns `201` and the created resource in the specified envelope. A valid but unmatched conference ID on either child list returns the existing empty collection shape. See [§3](#3-request-validation-and-errors) for shared errors and [§6](#6-response-graphs-and-ordering) for read graphs and operation-specific write responses. The [legacy HTTP captures](evidence/http-summary.txt) and the [legacy Swagger examples](../../../backend/BrownEvents.Api/Swagger/ApiDocumentationOperationFilter.cs) are the comparison baseline.

| Method and exact route | Input | Success | Expected endpoint errors and active consumer |
| --- | --- | --- | --- |
| GET `/api/conferences` | None | `200` Conference array, or `[]` | Shared server errors. Conference list renders the array. |
| GET `/api/conferences/{id}` | Conference path ID | `200` Conference | `400` invalid ID, `404` missing row. Conference detail. |
| POST `/api/conferences` | Conference fields. `title`, `startDate`, `endDate` required. Optional `status` defaults to `UPCOMING`. Remaining fields are optional and nullable. | `201` created Conference | `400` invalid input. Client helper has no active caller. |
| PUT `/api/conferences/{id}` | Conference path ID and Conference fields under §5 | `200` updated Conference | `400` invalid input, `404` missing row. Client helper has no active caller. |
| GET `/api/conferences/{id}/sessions` | Conference path ID | `200` `{"data":[…]}` of Sessions. No matches, including an unknown conference, returns `{"data":[]}`. | `400` invalid ID. Conference detail and session cards. |
| POST `/api/conferences/{id}/sessions` | Conference path ID and Session fields. `title`, `startTime`, `endTime`, `capacity` required. Remaining fields are optional and nullable. | `201` `{"data":{…}}` containing the created Session | `400` invalid input or invalid speaker/room reference, `404` missing conference. No active caller. |
| GET `/api/conferences/{id}/registrations` | Conference path ID | `200` Registration array. No matches, including an unknown conference, returns `[]`. | `400` invalid ID. Conference detail renders attendee identity and registration fields. |
| POST `/api/conferences/{id}/register` | Conference path ID and Registration input in §4 | `201` created Registration | `400` invalid input, `404` missing conference, `409` repeat. Both registration forms. |
| GET `/api/sessions/{id}` | Session path ID | `200` Session | `400` invalid ID, `404` missing row. Session detail uses speaker and room. |
| PUT `/api/sessions/{id}` | Session path ID and Session fields under §5 | `200` updated Session | `400` invalid input or invalid speaker/room reference, `404` missing row. No active caller. |
| GET `/api/speakers` | None | `200` Speaker array, or `[]` | Shared server errors. Client helper has no active caller. |
| POST `/api/speakers` | `firstName`, `lastName` required. Optional nullable `bio` and `email`. | `201` created Speaker | `400` invalid input. No active caller. |

**Writable field groups.** Conference fields are `title`, `description`, `location`, `venue`, `startDate`, `endDate`, `status`, `maxAttendees`, `organizerName`, and `website`. Session fields are `title`, `description`, `startTime`, `endTime`, `capacity`, `speakerId`, and `roomId`. Server-owned IDs, ownership fields and relationship objects are outside the writable field groups and are rejected under §3.

## 3. Request validation and errors

Use `class-validator` with `ValidationPipe` for input validation. Invalid input returns field-level `400` with reasons and leaves the database unchanged. Malformed JSON or an invalid body shape identifies the body in the field list. Invalid path IDs identify `id`. Preserve JSON structure on all errors, with meaningful status codes and no stack traces, SQL parameters, or internal database messages in responses. Unsupported body media types return a structured `415`.

Accept only the documented writable body fields. Server-owned IDs (including `id`), body ownership overrides (including `conferenceId`), unknown keys and navigation payloads return structured field-level `400`. The four registration extras in §4 are the sole exception. This intentionally changes legacy behavior that ignored or bound some undeclared fields.

**Validation rules.**

- Path IDs and supplied FK IDs are positive signed 32-bit integers. Body numbers and strings use their declared JSON types. Required text fields are nonblank. Nullable text remains nullable and accepts ordinary strings. Email is validated when required or supplied non-null. Registration email validation applies to the exact submitted string.
- Capacity and a supplied non-null `maxAttendees` are positive signed 32-bit integers. Date ranges require end at or after start after offset interpretation and precision handling. This validates values without adding a registration limit or a session scheduling rule.
For a structurally valid write, a missing path resource or write parent returns `404` with a JSON body. A supplied non-null speaker or room ID with no referenced row returns `400` identifying that field. Validate request shape before reporting a missing resource. An unexpected failure returns a generic structured `500`.

**Error envelope.** Every error body contains `statusCode` (number matching the HTTP status), `code` (stable machine-readable string), and `message` (safe human-readable string). Field-level validation failures also contain `errors`, a nonempty array of objects with string `field` and `message` properties. Unexpected failures use a generic message and expose no internal details. The current Fetch client displays the error text without parsing the envelope.

| HTTP | Code | Condition |
| --- | --- | --- |
| `400` | `VALIDATION_ERROR` | Request validation failed, including malformed input, path IDs, and invalid optional FK references. |
| `404` | `NOT_FOUND` | A required resource or write parent is missing. |
| `409` | `DUPLICATE_REGISTRATION` | A repeat registration for the same conference and attendee. |
| `415` | `UNSUPPORTED_MEDIA_TYPE` | The write body has an unsupported media type. |
| `500` | `INTERNAL_SERVER_ERROR` | An unexpected failure, with a generic safe message. |

```json
{
  "statusCode": 400,
  "code": "VALIDATION_ERROR",
  "message": "Request validation failed",
  "errors": [{ "field": "startDate", "message": "startDate is required" }]
}
```

## 4. Registration and duplicates

Require nonblank `firstName` and `lastName` plus a valid `email`. Accept and discard `phone`, `company`, `dietaryRequirements`, and `sessionId` before persistence. These are the only extra body fields accepted under §3. The path identifies the conference. Set the new registration's `status` to `CONFIRMED` and `registeredAt` from the server's UTC clock.

Reuse the attendee for an exact email match, leaving existing name and email unchanged. Valid case variants are distinct. Resolve or create the attendee and insert the registration atomically. Concurrent same-email submissions must resolve the same identity. A new registration for an existing `(conferenceId, attendeeId)` returns structured `409`. A different conference may create a distinct registration for the attendee. A fresh schema enforces uniqueness under concurrency. Document in the eventual implementation that a failed registration could otherwise leave an attendee without its intended registration.

Keep historical attendees, registrations, IDs and relationships. Inventory exact-email ambiguities and duplicate pairs before populated adoption. Any reconciliation requires explicit approval. [D01–D03](decisions.md#d01--exact-email-identity) · [Legacy registration source](../../../backend/BrownEvents.Api/Services/RegistrationService.cs#L15) · [Repeat capture](evidence/http-summary.txt#L108)

## 5. PUT replacement

| Operation | Required | Nullable, cleared on omission or explicit null |
| --- | --- | --- |
| Conference PUT | `title`, `startDate`, `endDate`, `status` | `description`, `location`, `venue`, `maxAttendees`, `organizerName`, `website` |
| Session PUT | `title`, `startTime`, `endTime`, `capacity` | `description`, `speakerId`, `roomId` |

Explicit null for a required field returns field-level `400`. Conference PUT uppercases the supplied nonblank status. Conference POST accepts an open nonblank status string as supplied, defaulting to `UPCOMING` only when omitted. The path selects the entity. A body `id` or `conferenceId` is rejected with field-level `400`. A session retains its existing conference. An invalid replacement leaves all fields and related rows intact. [D04 and D05](decisions.md#d04--validated-put-replacement) · [Legacy title-only captures](evidence/http-summary.txt#L146)

## 6. Response graphs and ordering

Return the following field names wherever the corresponding entity appears. A `?` below denotes a nullable scalar. Navigations can contain nulls as defined below.

| Entity | Scalar fields | Navigations |
| --- | --- | --- |
| Conference | `id`, `title`, `description?`, `location?`, `venue?`, `startDate`, `endDate`, `status`, `maxAttendees?`, `organizerName?`, `website?` | `sessions[]`, `registrations[]` |
| Session | `id`, `title`, `description?`, `startTime`, `endTime`, `capacity`, `conferenceId`, `speakerId?`, `roomId?` | `conference`, `speaker`, `room` |
| Speaker | `id`, `firstName`, `lastName`, `bio?`, `email?` | `sessions[]` |
| Room | `id`, `name`, `capacity`, `location?` | `sessions[]` |
| Attendee | `id`, `firstName`, `lastName`, `email` | `registrations[]` |
| Registration | `id`, `registeredAt`, `status`, `conferenceId`, `attendeeId` | `conference`, `attendee` |

- GET responses preserve verified reachable data on direct and inverse relationships, including cross-conference entities reached through shared speakers, rooms, or attendees. Root filters select the endpoint's root rows. They do not filter those nested relationships. Keep the fields and array membership at each depth, including repeated entities on different branches.
- A repeated entity on the active serialization path appears as JSON null at that reference or array position. An absent optional singular relation is null. An empty navigational collection is `[]`. Keep explicit nullable fields. Exclude `lazyLoader` from business responses.
- Sort all root arrays by numeric ID ascending, including `data` in the conference sessions envelope. Preserve nested membership, duplicate occurrences and null counts. Undocumented nested positions carry no guarantee.
- Reads reflect committed data and give equivalent results for identical database state independent of earlier requests. Match the captured graph evidence after accounting for approved differences. The approved scope permits no arbitrary depth cap, global deduplication or ID-only substitution for required objects.

### Immediate write responses

Use the persisted scalar fields and retain the established JSON fields and envelopes. Immediate write responses and later GET responses can differ in navigation population under the rules below. The difference affects the response graph while the underlying business data and relationships are preserved.

| Operation | Immediate navigation population | Legacy HTTP evidence |
| --- | --- | --- |
| POST conference | Created entity with `sessions: []` and `registrations: []`. | [Conference create](evidence/http-summary.txt#L55) |
| POST speaker | Created entity with `sessions: []`. | [Speaker create](evidence/http-summary.txt#L93) |
| POST session | Created entity in `data`. Keep `conferenceId`, `speakerId` and `roomId` as persisted. Return `conference: null`, `speaker: null` and `room: null`. | [Session create and later read](evidence/http-summary.txt#L76) |
| POST registration | Created entity with `conference: null` and the observed attendee object containing `id`, `firstName`, `lastName`, `email` and `registrations`. The created registration appears as a cycle-null entry in `attendee.registrations`. For a new attendee the array is `[null]`. Preserve observed prior registration entries for a reused attendee, without expanding the immediate response into the GET graph. | [New attendee, repeat and later read](evidence/http-summary.txt#L97) |
| PUT conference | Persisted updated entity with `sessions` and `registrations` reflecting the committed relationships. Empty collections are `[]`. Preserve the verified fields and members of populated collections. | [Conference PUT, empty collections](evidence/http-summary.txt#L67) · [Conference PUT, populated collections](evidence/http-summary.txt#L146) |
| PUT session | Persisted updated entity with its `conference` and its current `speaker` and `room` references. A cleared or absent speaker or room is null. Populated references represent the committed association and use the agreed field and cycle rules. | [Session PUT with cleared links](evidence/http-summary.txt#L89) |

For either PUT, derive relationship membership and presence from the committed update. Prior requests or tracker history must have no effect. Apply the cycle-null rule to the agreed navigations. Verify all six write responses separately from the read graphs.

**Evidence gaps.** The registration repeat capture establishes a prior attendee-registration entry and the new cycle-null entry. That fixture now returns `409`. Verify the earlier-entry shape and depth for a successful registration of the same attendee at a different conference. The PUT captures show conference collections and a session with cleared optional links. They do not establish full populated PUT graph depth or the detailed shape of PUT with both optional session links present. Add targeted legacy fixtures before locking assertions for those cases. Preserve verified fields and membership while resolving these gaps.

## 7. Date/time wire semantics and precision

Apply one persisted-value format to `startDate`, `endDate`, `startTime`, `endTime` and `registeredAt` on successful POST, PUT and GET, including nested entities. Emit finite values as `YYYY-MM-DDTHH:mm:ss[.fraction]` without an offset or `Z`. Lossless read and write transport is mandatory. Preserve all six stored fractional digits of precision. Build responses from stored values and keep timestamp serialization out of lossy JavaScript `Date` conversions. An immediate write and a later GET must return the same timestamp string for the same unchanged field. [D08](decisions.md#d08--persisted-value-timestamps) · [Prisma verification](evidence/prisma-timestamp-spike.md)

Accept ISO date-only values and ISO date-times. A date-time has hours and minutes, optional seconds and an optional fractional-seconds part of one to seven digits. It may end with `Z` or an explicit numeric offset such as `+02:00`. Date-only input becomes midnight and omitted seconds become zero. Offset-less values retain the supplied calendar fields. Convert offset-bearing values to UTC calendar fields before storage in `timestamp without time zone`. Truncate the seventh fractional digit before storage at PostgreSQL `timestamp(6)` precision. More than seven fractional digits return field-level `400`. Validate calendar values and reject new infinity writes, including sentinel literals.

Trim trailing fractional zeroes from output and omit the fractional part when it is zero, preserving the stored microsecond value. For example, `2026-12-10T11:00:00.1234567+02:00` stores the UTC calendar value and returns `2026-12-10T09:00:00.123456`.

Preserve historical `infinity` and `-infinity` without changing stored values or silently returning null. Their HTTP encoding remains open. Adoption of any populated database containing them requires an approved encoding and compatibility tests. Prisma introspection establishes the physical mapping. The isolated spike found precision and sentinel losses in ordinary runtime values. The future `plan.md` will choose the concrete lossless transport. [Captured legacy date forms](evidence/http-summary.txt#L55)

## 8. Physical PostgreSQL compatibility

The fresh legacy capture shows six tables in `public`, 38 columns, quoted PascalCase column names, and integer `"Id"` primary keys generated by default as identity. All five timestamps are non-null `timestamp without time zone` with microsecond precision. String columns are `text`. The captured schema contains no database default for a status or timestamp field. [Physical catalog](evidence/physical-schema.txt) · [Schema DDL](evidence/schema-only.sql)

| Table | Nullable physical columns | FK and index behavior |
| --- | --- | --- |
| `conferences` | `Description`, `Location`, `Venue`, `MaxAttendees`, `OrganizerName`, `Website` | Principal for sessions and registrations. |
| `sessions` | `Description`, `SpeakerId`, `RoomId` | Index each FK. Conference deletion cascades. Speaker/room deletion is `NO ACTION`. |
| `speakers` | `Bio`, `Email` | Principal for optional session speaker. |
| `rooms` | `Location` | Principal for optional session room. |
| `attendees` | None | Principal for registrations. Fresh schema must prevent duplicate exact identities under concurrency. |
| `registrations` | None | Index both FKs. Conference/attendee deletion cascades. Fresh schema enforces unique `(ConferenceId, AttendeeId)`. |

All captured FKs use `ON UPDATE NO ACTION`. The DDL is the physical baseline for compatibility, including keys, sequence ownership, FK actions and indexes. Uniqueness for fresh registration writes is an intentional addition. Preserve existing rows, IDs, links and effective allocation of new IDs on adoption.

**Populated fallback.** Inventory the target read-only and rehearse on a restored clone. Compare columns, keys, actions, indexes, defaults, sequence ownership and allocation, extra objects, duplicate groups, and sentinels. Stop on drift and obtain approval for reconciliation. Compare the actual schema before recording a baseline as applied. Existing tables cannot be assumed to match the isolated capture. Rehearse reviewed forward migrations, verify Prisma reads and writes, and validate post-cutover data and the approved rollback path. Automatic reset, destructive migration, and unconditional demo seeding on adopted data are prohibited. [D02, D08 and D09](decisions.md#d09--fresh-deployment-and-verified-adoption)

## 9. Fresh database and demo seed

An initial versioned Prisma migration brings an empty PostgreSQL database to the target schema. The demo stack seeds the legacy dataset deterministically and becomes ready only after database preparation succeeds. Preserve the values and relationships from `DataSeeder`: three conferences, seven sessions (three, two and two by conference), three speakers, four rooms, and zero attendees or registrations.

The seed is atomic and retry-safe. A failed seed leaves no partial demo dataset. Repeated startup or concurrent seed execution does not duplicate demo records or overwrite user data. Verify the migration and seed from an empty database and repeat them against the resulting database. [DataSeeder.cs](../../../backend/BrownEvents.Api/Data/DataSeeder.cs) · [Physical capture](evidence/physical-schema.txt#L100)

## 10. BEVN-003 findings and dispositions

These are scope and verification dispositions for [BEVN-003](../../tech-debt-audit.md#3-findings-grouped-by-category).

| ID | Disposition |
| --- | --- |
| TD-001 | EXT-150. Concurrent requests have no shared mutable ORM-tracked entity state. |
| TD-002, merged TD-003 | EXT-150. Database calls on request paths are asynchronous. |
| TD-004 | EXT-150. Responses preserve approved graphs with bounded SQL and no serialization-triggered per-entity reads. |
| TD-005 | EXT-150 measures payload and result-row growth. Existing lists remain complete. Document the remaining unbounded payload and track a separate **Collection resource policy** follow-up for any pagination or limit change. |
| TD-006 | EXT-150. Exact identity, structured repeat conflict and concurrency-safe uniqueness. Historical reconciliation remains gated. |
| TD-008 | EXT-150. Registration rollback and atomic multi-step writes. |
| TD-009, merged TD-011 | EXT-150. Field validation, controlled relation errors, and structured failures. |
| TD-010 | EXT-150. Server-owned IDs and relationship data are isolated from writable input. |
| TD-012 | EXT-150 deployment integration. Configure a policy that permits the current React browser origin, including preflight. Confirm target origins before deployment. |
| TD-014 | EXT-150 omits sensitive backend payload and SQL parameter logging. **Browser diagnostic redaction** remains a frontend follow-up. |
| TD-015 | **Frontend API origin configuration.** Preserve the local endpoint in EXT-150. Remote browser support requires separate approval or a compatible deployment design. |
| TD-016 | EXT-150 tolerates and discards known extras. **Remove unsupported registration inputs** remains frontend work. |
| TD-017 | **BEVN-115 — Refresh registration list after modal submission.** |
| TD-018, merged TD-019 | **Isolate frontend route state and stale requests.** |
| TD-020 | **Correct confirmation-email copy.** Email delivery is outside EXT-150. |
| TD-021 | **Validate session/conference link context in React.** |
| TD-022 | **Improve frontend keyboard, form and dialog accessibility.** |
| TD-023 | **Remove unused registration deletion helper.** No endpoint is added. |
| TD-024 | EXT-150 ports legacy backend tests and verifies HTTP, PostgreSQL and migration behavior. Broader **Frontend end-to-end coverage** follows the Track B route. |
| TD-025 | EXT-150. Versioned schema migration with verified adoption. |
| TD-026 | EXT-150. Atomic, deterministic, retry-safe demo seed. |
| TD-028 | EXT-150 controls the new backend Docker build context. **Frontend Docker context hygiene** is a follow-up. |
| TD-007, TD-013 | Audit appendix product decisions outside this scope. Capacity enforcement and access policy require separate approval. |
| TD-027 | CI restoration belonged to EXT-110. EXT-150 updates its backend build and test job. |

The eventual PR must account for each finding and distinguish implemented fixes from follow-ups and excluded product scope. The requirement to fix audit defects coexists with unchanged React behavior. D10 resolves the migration scope by retaining named frontend follow-ups. [D10](decisions.md#d10--backend-and-integration-debt)

## 11. Bounded-query requirements

**Mandatory.** Each list operation has a finite, documented SQL statement ceiling that does not grow with root count, related row count, or reachable graph depth. Verify the ceiling on conference list, conference sessions, conference registrations and speaker list through the complete HTTP response. Count business statements and report transaction and connection housekeeping separately. Warm caches cannot establish the bound. Exercise both cold and warm cases. Preserve the full required response when data grows. The bound does not limit payload bytes, result rows or serialization cost.

The future `plan.md` will choose and justify the loading strategy, the SQL statement ceiling for each list, and the measurement approach. It must include an early gate that proves full graph compatibility and bounded statements through the complete response before the broader API port proceeds. This specification leaves the mechanism open.

**Optional performance goals.** BEVN-101 proposes at most one business SELECT for empty or unknown session lists and seven for nonempty sessions fixtures. It also proposes no median regression at 10 sessions cold or 10 and 50 warm, and at least 10% improvement at 50 cold. Treat those numerical goals as diagnostic targets. Report statements, bytes, result rows and latency, including any unmet goals. [BEVN-101 baseline and acceptance proposals](../../performance/bevn-101-investigation.md#deferral-and-ext-150-verification)

## 12. API, integration and performance test matrix

| Suite | Mandatory verification |
| --- | --- |
| Port existing unit tests | All seven legacy cases in Jest or Vitest. Conference list count, create/persistence, title and status update, missing update, conference session filtering, session title and capacity update, and missing session update. |
| HTTP and Swagger | All 12 methods/routes, four `201` responses, both session envelopes, array empties, missing IDs, and expected resource data. Verify the structured envelope and codes in §3, including a safe unexpected `500`. Serve Swagger UI at `/swagger` and the OpenAPI document at `/swagger/v1/swagger.json`. Verify that the document covers all 12 operations, their payloads, schemas, examples and errors. |
| Writes and integrity | Both React registration payloads, same-email and case-variant behavior, existing-name reuse, concurrent duplicates, different conferences, and failure after attendee resolution. Validate both complete PUTs, optional clears, and unchanged rows on invalid requests. Assert field-level `400` for server-owned IDs, ownership overrides, unknown fields and navigation payloads, with only the four registration extras accepted and discarded. |
| Graph and order | Compare raw shapes and semantic contents across all root operations, both write/read forms, and cold/warm sequences. Include optional links, cross-conference paths via each relation type, inverse arrays, repetitions, null placeholders, and reversed insertion. Verify each POST and PUT navigation rule separately from later GET responses. Include a reused attendee registering at a different conference and PUT fixtures with populated links. Verify freshness and independence from request history. |
| Timestamp | Compare HTTP strings with stored values for all five columns, including nested responses. Verify date-only input, omitted seconds, offset-less input and UTC conversion. Submit six fractional digits and verify all are preserved. Submit seven and verify truncation before storage, and reject longer fractions. Check output with trimmed trailing zeroes, no fractional part at zero and no offset or `Z`. Verify round-trip fidelity through PostgreSQL. Assert immediate POST/PUT timestamp strings equal the stored values in wire format and the corresponding later GET strings for unchanged fields. Reject new sentinels and verify both historical sentinels if fallback data contains them. |
| PostgreSQL and seed | Test fresh setup, repeat start and seed rollback. Rehearse matching and drifted clones. Verify adoption stops on drift, ambiguous history, or unresolved sentinel policy. Verify IDs, FKs, sequence allocation and data preservation. |
| React and deployment | Exercise conference list/detail, session list/detail and both registration paths without source changes. Check browser-local date/time rendering in UTC and non-UTC zones, including near midnight and a daylight-saving transition. Verify configured CORS and Compose startup, plus CI backend build/tests and the existing frontend build. |
| SQL and performance | Verify the mandatory bound for each list operation. Include 0, 1, 10 and 50 sessions, unknown parent, shared relations, deeper connected fixtures and increasing roots for other lists. Record connection housekeeping, bytes, database rows, and full-response time. For optional latency comparisons, use the BEVN-101 five-cold/five-warm protocol. |

Test evidence is pending for the migrated application. [Legacy xUnit inventory](../../architecture.md#9-test-coverage)

## 13. Approved deviations from legacy

### HTTP status transitions

| Scenario | Legacy HTTP | EXT-150 HTTP |
| --- | --- | --- |
| Successful GET | `200` | `200` with the required read shape. |
| Successful POST | `200` | `201` with the created resource and operation-specific navigations. |
| Successful PUT | `200` | `200` with the persisted updated entity and deterministic navigations. |
| Malformed request input | Captured malformed JSON and date cases returned empty `500`. | Structured field-level `400`. |
| Missing resource on GET or PUT | Empty `404` | `404` with a structured JSON body. |
| Missing conference on session creation or registration | Empty `500` in the captured cases. | Structured `404`. |
| Invalid non-null optional FK | Empty `500` in the captured speaker and room cases. | Structured field-level `400` for `speakerId` or `roomId`. |
| Duplicate registration | `200` with another registration. | Structured `409` without another registration. |
| Malformed path ID | Captured conference detail returned empty `404`. Conference sessions returned `200 {"data":[]}`. | Structured field-level `400` for `id`. |
| Empty child list with a valid path ID, including an unknown conference | `200 {"data":[]}` for sessions and `200 []` for registrations. | Same status and respective empty shapes. |

[Legacy status captures](evidence/http-summary.txt#L119) · [Duplicate registration capture](evidence/http-summary.txt#L108) · [Issue #7](https://github.com/maiano/brown-events-pilot/issues/7)

### Status values and casing

| Scenario | EXT-150 behavior |
| --- | --- |
| Conference POST with omitted status | Defaults to `UPCOMING`. |
| Conference POST with supplied status | Preserves the supplied casing of a valid nonblank string. |
| Conference PUT | Requires a nonblank status and uppercases the supplied value. |
| GET | Returns stored casing. |
| Registration POST | Server assigns `CONFIRMED`. Status is outside the writable registration fields. |
| Historical custom statuses | Remain readable as stored. The vocabulary stays open. |

[Conference status captures](evidence/http-summary.txt#L55) · [D05](decisions.md#d05--open-status-strings)

### Other intentional compatibility changes

| Deviation | Basis and effect |
| --- | --- |
| Strict writable-field allowlist | §3. Server-owned IDs, ownership overrides, unknown keys and navigation payloads now return field-level `400`. Some were ignored or bound by the legacy app. The four React registration extras remain accepted and discarded. |
| Validated replacements and atomic registration | D01–D05. Invalid replacements leave rows unchanged. A failed registration cannot leave a newly created attendee behind. |
| Deterministic navigation population | D06. Write shapes follow §6. Later GET can populate more navigations. EF proxy metadata is excluded. |
| Stable root order | D07. Sort by ID ascending. Nested relationship membership, duplicates and cycle nulls remain contractual. |
| Persisted finite timestamp format | D08. Responses use stored microsecond values. Explicit offsets are converted before storage, and a seventh fractional digit is truncated. |
| Versioned database startup | D09. The initial migration and deterministic, atomic seed replace startup `EnsureCreated()` and independent seed saves. |

## 14. Outstanding verification gates

| Gate | Must be resolved by |
| --- | --- |
| Verify the immediate registration POST response when an attendee with a prior registration at another conference successfully registers. Confirm prior-registration entries and the cycle-null placeholder. | Early implementation gate, before broader API port |
| Verify populated conference PUT and session PUT response graphs against targeted legacy fixtures. Include a session with both optional links populated. | Early implementation gate, before broader API port |
| Prove full graph compatibility and bounded list SQL statements through complete response serialization. | Early implementation gate, before broader API port |
| Verify deployment origins and local React access, and record the named frontend follow-ups. Existing absolute loopback URL constrains remote access. | Migration acceptance |
| Verify PostgreSQL concurrency, transaction rollback, lossless timestamp transport, HTTP round trips, browser rendering, and both Swagger endpoints. | Migration acceptance |
| Verify actual deployed catalog/data, approve any duplicate reconciliation and sentinel HTTP representation, and rehearse the approved cutover and rollback window. | Before adopting a populated database. Fresh deployment can proceed independently. |

## 15. Issue #7 Definition of Done traceability

| Issue #7 requirement | Spec and required evidence |
| --- | --- |
| NestJS + Prisma in TypeScript, PostgreSQL retained | §1 and §8. Build plus PostgreSQL integration evidence. |
| Same API surface, paths, methods and required data, unchanged React | §2 and §6. All 12 HTTP fixtures and unchanged browser journeys in §12. |
| Demo seed equivalent to DataSeeder | §9. Exact dataset, linked values, retry and rollback verification. |
| Same response structures and structured errors, no raw stacks | §2, §3 and §6. Read and operation-specific write shape comparisons, plus error probes. |
| Every successful POST returns `201` and created resource | §2. Four HTTP assertions including the session envelope. |
| `class-validator` and `ValidationPipe`, field-level `400` | §3–§5. Strict allowlist tests, the four registration exceptions and non-mutation tests in §12. |
| Multi-step writes atomic using `$transaction`, with a brief explanation in code | §4 and §9. Registration and seed rollback tests, plus implementation review of the corruption scenario. |
| BEVN-003 backend defects fixed and accounted for in PR | §10. Per-ID evidence and explicit follow-ups. |
| Existing backend unit tests ported and passing in Jest or Vitest | §12. Seven corresponding test results. |
| BEVN-002 Swagger UI and OpenAPI document | §12. Verify `/swagger`, `/swagger/v1/swagger.json` and documentation for all 12 operations. |
| No N+1 queries, bounded list statements | §11 and §12. Plan-justified per-list ceilings and an early graph compatibility and SQL-bound proof, followed by measured cold/warm acceptance results. |
| EXT-110 CI builds and tests the new backend | §1 and §12. Green updated backend job and existing frontend build. |
| `docker compose up --build` works and README updated | §1, §8–§9 and §12. Fresh stack and smoke checks, plus README run and adoption instructions. |

Source of truth: [Issue #7](https://github.com/maiano/brown-events-pilot/issues/7). Repository review, devlog, and PR linkage apply at task completion. [AGENTS.md](../../../AGENTS.md#definition-of-done)
