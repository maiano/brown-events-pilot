# EXT-150 architecture decisions

These records capture the approved behavioral basis for [Issue #7](https://github.com/maiano/brown-events-pilot/issues/7). The acceptance tests below describe future verification. The final specification records the approved HTTP contract and remaining implementation gates.

## D01 — Exact email identity

- **Chosen behavior.** Match email exactly. Preserve casing and the stored value. Apply no automatic trimming, case folding, or other normalization. Reuse the matching attendee and preserve their stored name.
- **Evidence.** The service compares email directly. The repeated submission reused the same attendee and original name. [RegistrationService.cs](../../../backend/BrownEvents.Api/Services/RegistrationService.cs#L15) · [Repeat capture](evidence/http-summary.txt#L108)
- **Legacy compatibility.** Retains the lookup rule. Format validation can reject inputs the legacy app accepted.
- **Acceptance.** Exact matches reuse the original attendee. Valid case variants remain distinct. Invalid surrounding whitespace is rejected without rewriting the input.
- **Gate.** Verify exact comparison on PostgreSQL and concurrency-safe resolution for first-time attendees. D02 governs ambiguous historical matches.

## D02 — Historical rows and duplicate prevention

- **Chosen behavior.** Preserve historical attendees, registration rows, IDs and references. A repeat `(conferenceId, attendeeId)` returns structured `409` with code `DUPLICATE_REGISTRATION`. Enforce uniqueness under concurrent writes on a fresh schema. Existing duplicate groups require inventory and explicit approval of reconciliation before adoption can proceed.
- **Evidence.** Captures show two successful registrations tied to one attendee and a failed missing-parent write. The captured DDL has separate non-unique FK indexes. [Repeat capture](evidence/http-summary.txt#L108) · [Missing parent capture](evidence/http-summary.txt#L136) · [Legacy DDL](evidence/schema-only.sql#L244)
- **Legacy compatibility.** Repeats formerly created another row. The rejection now reaches the existing React error path.
- **Acceptance.** Concurrent and sequential repeats produce one creation and a conflict for subsequent attempts. Different conferences can reuse the attendee. Failed registration leaves no new attendee or registration. Historical adoption checks retain every row unless reconciliation is explicitly approved.
- **Gate.** Demonstrate concurrency and rollback on PostgreSQL. Stop adoption on ambiguous identity or duplicate groups until the operator approves a disposition.

## D03 — Registration request compatibility

- **Chosen behavior.** Accept and discard `phone`, `company`, `dietaryRequirements`, and `sessionId`. Persist only the authoritative attendee fields and server-owned registration fields. Registration remains conference-level. These four keys are the only exception to the strict writable-field allowlist in [spec §3](spec.md#3-request-validation-and-errors).
- **Evidence.** Both React payloads succeeded against the legacy endpoint. The modal sends a session ID or null. [Standalone form](../../../frontend/src/pages/RegistrationPage.jsx#L9) · [Modal payload](../../../frontend/src/pages/ConferenceDetailPage.jsx#L106) · [Registration captures](evidence/http-summary.txt#L97)
- **Legacy compatibility.** The four fields remain tolerated. Other undeclared keys now return structured field-level `400`, including previously ignored server-owned fields.
- **Acceptance.** Submit both form shapes with non-empty extra fields and with null and populated `sessionId`. Assert successful creation and absence of the discarded values from storage and the response.
- **Gate.** Verify both unchanged React forms and input isolation from nested graph writes.

## D04 — Validated PUT replacement

- **Chosen behavior.** Conference PUT requires `title`, `startDate`, `endDate`, and `status`. Session PUT requires `title`, `startTime`, `endTime`, and `capacity`. Omitted nullable fields clear. Explicit null clears a nullable field and fails validation for required fields. Invalid input returns field-level `400` with code `VALIDATION_ERROR` without changing rows. The path selects the resource and session ownership stays fixed. Body `id` and `conferenceId` return field-level `400`.
- **Evidence.** Title-only legacy PUTs succeeded and returned default dates. Explicit null cleared the optional session FKs. [Conference update service](../../../backend/BrownEvents.Api/Services/ConferenceService.cs#L34) · [Session update cases](evidence/http-summary.txt#L89) · [Title-only PUT captures](evidence/http-summary.txt#L146)
- **Legacy compatibility.** Missing required input now fails instead of writing model defaults. New writes cannot create infinity sentinels through defaults.
- **Acceptance.** Test full replacements, missing required fields, explicit nulls, optional omissions, invalid date ranges and related IDs. Verify database state on rejection.
- **Gate.** Verify the approved validation rules and honor D08 for timestamp inputs and historical rows.

## D05 — Open status strings

- **Chosen behavior.** Conference status is a nonblank string with an open vocabulary. POST defaults to `UPCOMING` on omission and preserves an explicitly supplied value. PUT requires status and uppercases the supplied value. Registration status remains server-assigned `CONFIRMED`.
- **Evidence.** Legacy POST returned `active`, PUT returned `ACTIVE`, and the conference model defines the default. React lowercases status for badge styling and displays the stored text. [Conference captures](evidence/http-summary.txt#L55) · [Conference model](../../../backend/BrownEvents.Api/Models/Conference.cs#L20) · [Conference card](../../../frontend/src/components/ConferenceCard.jsx#L10)
- **Legacy compatibility.** Retains the observed create/update casing and default. Blank and invalid values now fail validation.
- **Acceptance.** Exercise omission on POST, mixed-case POST and PUT, arbitrary nonblank values, and null or blank input. Verify pre-existing values are read as stored.
- **Gate.** Verify casing, default, and displayed labels against the published examples.

## D06 — Verified business response graph

- **Chosen behavior.** Preserve verified business fields, inverse and cross-conference relationships, repeated entities and approved cycle-null semantics. Exclude EF-specific `lazyLoader`. Use the capture-backed create shapes and deterministic PUT navigation rules in [spec §6](spec.md#immediate-write-responses). Bound SQL statement counts on list operations.
- **Evidence.** The session and registration fixtures exposed cross-conference data. Some detail and update captures exposed `lazyLoader`. The frontend review found no direct, indirect or generic rendering dependency on it. Whole-object console logs may show it incidentally. [HTTP graph captures](evidence/http-summary.txt#L25) · [BEVN-101 investigation](../../performance/bevn-101-investigation.md#root-cause-and-baseline) · [React session detail](../../../frontend/src/pages/SessionDetailPage.jsx#L50) · [React registration rows](../../../frontend/src/pages/ConferenceDetailPage.jsx#L258)
- **Legacy compatibility.** Removes proxy metadata and makes navigation population deterministic for each operation. Immediate write responses and subsequent GET responses may populate different navigations.
- **Acceptance.** Compare relationship membership, scalar values, duplicates, field presence and cycle nulls on all operations. Include cross-conference fixtures and cold/warm sequences.
- **Gate.** Capture under-evidenced populated PUT and reused-attendee POST cases in §6. The future plan must justify its loading strategy, per-list SQL ceilings and measurement approach, with an early proof of graph compatibility and bounded statements.

## D07 — Stable root ordering

- **Chosen behavior.** Sort root arrays by numeric `id` ascending, including the session envelope's `data` array. Nested arrays preserve membership, duplicates and null counts. Undocumented nested positions carry no guarantee.
- **Evidence.** Legacy list queries had no explicit ordering. React renders returned order, and BEVN-101 observed a proposed loader reordering root sessions and another moving nested null positions. [Legacy conference queries](../../../backend/BrownEvents.Api/Services/ConferenceService.cs#L16) · [Session list](../../../frontend/src/components/SessionList.jsx#L4) · [BEVN-101 comparisons](../../performance/bevn-101-investigation.md#candidates-and-compatibility)
- **Legacy compatibility.** Explicit stabilization can reorder legacy datasets whose root order differed from ID order.
- **Acceptance.** Use reversed-insertion and repeated-reference fixtures. Compare root ID sequences positionally and approved unordered nested arrays as multisets including nulls.
- **Gate.** Verify visible order in all React lists and preserve graph membership independently of sort order.

## D08 — Persisted-value timestamps

- **Chosen behavior.** Use one timezone-less ISO-like JSON representation of finite persisted values for GET and successful POST/PUT. Preserve all stored microseconds. Trim trailing fractional zeroes and omit the fractional part when zero. Accept ISO date-only and date-time input as specified in [spec §7](spec.md#7-datetime-wire-semantics-and-precision). Date-only becomes midnight. Offset-less values retain calendar fields and offset-bearing values convert to UTC calendar fields for storage. Truncate the seventh fractional digit before storage at PostgreSQL `timestamp(6)` precision and reject longer fractions. Construct responses from stored values and keep API serialization out of lossy JavaScript `Date` conversions. Preserve historical `infinity` and `-infinity` without changing stored values or silently returning null. Gate populated adoption on an approved HTTP representation and compatibility tests for any sentinels present.
- **Evidence.** Legacy immediate and reloaded timestamps differ. The spike demonstrated ordinary Prisma precision loss and silent JSON nulls for both infinities, plus a lossless SQL text path. [Legacy datetime captures](evidence/http-summary.txt#L55) · [Prisma spike](evidence/prisma-timestamp-spike.md)
- **Legacy compatibility.** Finite writes return the persisted calendar value. Seventh-digit truncation matches the observed legacy reload, while the immediate legacy response could carry the seventh digit or a timezone suffix.
- **Acceptance.** Verify six-digit preservation and seventh-digit truncation, including date-only input, `Z` and offsets. Assert round-trip fidelity and exact equality of timestamp strings across immediate POST/PUT, the stored value in wire format and later GET. Verify every nested timestamp and unchanged browser display. Verify both sentinels on a restored copy before any applicable adoption.
- **Gate.** Verify HTTP and browser behavior, and approve sentinel wire behavior before adopting a populated database containing either value.

## D09 — Fresh deployment and verified adoption

- **Chosen behavior.** Fresh PostgreSQL deployment is primary. Use an initial Prisma migration and deterministic demo seed. A populated database may use verified in-place adoption. Stop on drift and obtain approval for reconciliation. Automatic destructive migration is prohibited.
- **Evidence.** Legacy startup calls `EnsureCreated()`. Its fresh PostgreSQL catalog and demo values were captured in isolation. [Legacy startup](../../../backend/BrownEvents.Api/Program.cs#L73) · [Catalog capture](evidence/physical-schema.txt) · [Demo seeder](../../../backend/BrownEvents.Api/Data/DataSeeder.cs)
- **Legacy compatibility.** Replaces startup schema creation with versioned deployment. Seed contents and required links remain equivalent.
- **Acceptance.** Verify fresh startup, rerun and failure recovery. Rehearse a matching populated clone and a drifted clone. Compare rows, IDs, sequences, constraints and timestamp values.
- **Gate.** Before any adoption, verify deployed catalog equivalence and actual Prisma access, resolve duplicate and sentinel gates, and obtain approval for cutover and any rollback window.

## D10 — Backend and integration debt

- **Chosen behavior.** Fix the required backend and integration findings. Record named frontend-only follow-ups and preserve existing React behavior.
- **Evidence.** BEVN-003 identifies both backend and client defects. Issue #7 requires unchanged React compatibility, bounded queries, and working Docker and CI.
- **Legacy compatibility.** Backend validation, atomicity, diagnostics and migration behavior change as specified. Deferred findings remain open.
- **Acceptance.** Trace every audit ID to verified remediation, an owned follow-up, or an explicit scope exclusion in the eventual PR.
- **Gate.** Verify deployment origins, logging, image contexts and CI. Record any remaining collection resource limitation explicitly. [Audit](../../tech-debt-audit.md#4-migration-impact-ext-150) · [Issue #7](https://github.com/maiano/brown-events-pilot/issues/7)
