# EXT-150 Prisma timestamp spike

The spike used Node.js **24.22.3**, PostgreSQL **14.24**, Prisma CLI and Client **7.10.1**, `@prisma/adapter-pg` **7.10.1**, and `pg` **8.23.1**. PostgreSQL used `DateStyle = ISO, MDY`. Both the Node process and PostgreSQL session used UTC. Prisma introspected six tables from the [captured legacy DDL](schema-only.sql), mapped all five timestamp columns as `DateTime @db.Timestamp(6)`, and generated the client. The schema mapping alone did not establish lossless runtime behavior.

| Probe | Observed result |
| --- | --- |
| Whole-second finite value | PostgreSQL text `2026-12-10 09:00:00` became Prisma JSON `"2026-12-10T09:00:00.000Z"`. |
| Microsecond reads | `findMany` and `findUnique` returned JavaScript dates. SQL fractions `.123456` and `.654321` became `.123Z` and `.654Z`. Related reads and raw native-timestamp selection also lost precision. |
| Microsecond writes | Prisma accepted both a JavaScript `Date` and a timestamp string in the tested create calls. Six- and seven-digit fractions both stored as `.123` for the tested inputs. |
| Explicit offsets | `2026-12-10T11:00:00+02:00` stored as `2026-12-10 09:00:00` via both tested Prisma input paths. A bare PostgreSQL cast to `timestamp` kept `11:00:00`. The text write converted the offset with `timestamptz AT TIME ZONE 'UTC'`. |
| Seventh digit | PostgreSQL rounded `.1234567Z` to `.123457` in a direct cast. An explicit six-digit truncation before the text write stored `.123456`, matching the legacy fresh-process read in case `conference-created-fresh-process`. |
| `-infinity` and `infinity` | Both returned invalid JavaScript `Date` objects in ordinary reads. JSON serialization produced `null` for both without throwing. PostgreSQL retained both distinct values. |
| Title-only update | PostgreSQL retained the original microseconds and both sentinel values after Prisma updated the title. A full-row ORM response still lost precision and serialized either infinity as `null`. A text-cast `UPDATE … RETURNING` returned the original values intact. |
| Parameterized text projection | `timestamp::text` through Prisma `$queryRaw` preserved microseconds and both infinities as strings, including a join across conferences, sessions, and registrations. Parameterized text writes and an independent SQL readback confirmed stored values. |

## Reproduction

1. Create a disposable PostgreSQL 14.24 database with UTC and ISO date style. Apply [schema-only.sql](schema-only.sql), then insert conference fixtures with whole seconds, six digits, and both infinities. Also add a linked session and registration with microsecond and sentinel values.
2. In a separate workspace, use the versions above and supply only the disposable connection through Prisma configuration. Run `prisma db pull` and `prisma generate`. Connect using `@prisma/adapter-pg`.
3. Compare `findUnique`, `findMany`, related reads and `JSON.stringify` with independent `psql` selections of the same columns as `::text`. Check `getTime()` on the two returned sentinel dates. Exercise `.123456Z`, `.1234567Z`, a whole-second UTC value, and an explicit offset via Prisma create with both `Date` and string inputs where tested.
4. Repeat using tagged parameterized queries. For example, select `"StartDate"::text` with `WHERE "Id" = ${id}`, bind the input text for a UTC-adjusted write, and use `RETURNING "StartDate"::text`. Update only a title on finite and sentinel rows, and compare timestamp columns before and after the update.

The spike verified transport and database persistence. HTTP timestamp formatting, browser-local rendering, full response-graph integration and application-level SQL bounds remain unverified. Historical sentinel strings from PostgreSQL are evidence for preservation, with the public HTTP representation still gated. [Legacy HTTP captures](http-summary.txt#L55) · [Decision D08](../decisions.md#d08--persisted-value-timestamps)
