import { describe, expect, it } from 'vitest';
import { finiteTimestampCases, rejectedTimestampInputs } from '../fixtures/timestamp-cases.js';
import { checkValidation, conferenceBody, registrationBody, sessionBody, writeServer } from '../support/write-tests.js';

describe('lossless timestamp transport through writes', () => {
  const server = writeServer();
  const path = '/api/conferences';

  it('matches PostgreSQL text for all five fields across immediate writes, both PUTs and later GETs', async () => {
    const early = '2026-12-10T11:00:00.1234567+02:00';
    const late = '2026-12-10T05:30:00.654321-03:30';
    const c = await server.expect('POST', path, 201, { ...conferenceBody, startDate: early, endDate: late });
    const detail = `${path}/${c.id}`;
    const { data: s } = await server.expect('POST', `${detail}/sessions`, 201, { ...sessionBody, startTime: early, endTime: late });
    const r = await server.expect('POST', `${detail}/register`, 201, registrationBody);
    const readback = async () => (await server.sql.query(`
      SELECT c."StartDate"::text AS "startDate", c."EndDate"::text AS "endDate",
             s."StartTime"::text AS "startTime", s."EndTime"::text AS "endTime",
             r."RegisteredAt"::text AS "registeredAt",
             r."RegisteredAt" BETWEEN (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - interval '1 minute'
                                  AND (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AS "serverClock"
      FROM conferences c JOIN sessions s ON s."ConferenceId" = c."Id"
      JOIN registrations r ON r."ConferenceId" = c."Id"
      WHERE c."Id"=$1 AND s."Id"=$2 AND r."Id"=$3
    `, [c.id, s.id, r.id])).rows[0];

    const inserted = await readback();
    expect(inserted).toEqual({
      startDate: '2026-12-10 09:00:00.123456', endDate: '2026-12-10 09:00:00.654321',
      startTime: '2026-12-10 09:00:00.123456', endTime: '2026-12-10 09:00:00.654321',
      registeredAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/), serverClock: true,
    });
    for (const [body, fields] of [[c, ['startDate', 'endDate']], [s, ['startTime', 'endTime']], [r, ['registeredAt']]] as const) {
      for (const field of fields) expect(body[field]).toBe(inserted[field].replace(' ', 'T'));
    }
    expect((await server.expect('GET', `${detail}/registrations`, 200))[0].registeredAt).toBe(r.registeredAt);
    const sPath = `/api/sessions/${s.id}`;
    const replacementStart = '2026-12-10T09:05:00.000001';
    const replacementEnd = '2026-12-10T09:05:00.123400';
    const cUpdate = await server.expect('PUT', detail, 200, {
      ...conferenceBody, status: 'active', startDate: replacementStart, endDate: replacementEnd,
    });
    const sUpdate = await server.expect('PUT', sPath, 200, { ...sessionBody, startTime: replacementStart, endTime: replacementEnd });
    expect(cUpdate).toMatchObject({ startDate: replacementStart, endDate: '2026-12-10T09:05:00.1234' });
    expect(sUpdate).toMatchObject({ startTime: replacementStart, endTime: '2026-12-10T09:05:00.1234' });
    expect(await server.expect('GET', sPath, 200)).toEqual(sUpdate);
    expect(await server.expect('GET', detail, 200)).toMatchObject({
      startDate: cUpdate.startDate, endDate: cUpdate.endDate,
      sessions: [{ startTime: sUpdate.startTime, endTime: sUpdate.endTime }], registrations: [{ registeredAt: r.registeredAt }],
    });
    const updated = await readback();
    expect(updated).toEqual({
      ...inserted, startDate: '2026-12-10 09:05:00.000001', endDate: '2026-12-10 09:05:00.1234',
      startTime: '2026-12-10 09:05:00.000001', endTime: '2026-12-10 09:05:00.1234',
    });
    for (const input of rejectedTimestampInputs) {
      checkValidation(await server.json('PUT', detail, { ...conferenceBody, status: 'active', startDate: input }), 'startDate');
      checkValidation(await server.json('PUT', sPath, { ...sessionBody, endTime: input }), 'endTime');
    }
    checkValidation(await server.json('PUT', detail, {
      ...conferenceBody, status: 'active', startDate: late, endDate: early,
    }), 'endDate');
    checkValidation(await server.json('PUT', sPath, { ...sessionBody, startTime: late, endTime: early }), 'endTime');
    expect(await readback()).toEqual(updated);
  });

  it('returns the full persisted microsecond fraction of the generated registration clock', async () => {
    const conference = await server.expect('POST', path, 201, conferenceBody);
    // Pin the fractional part only within this test database to make the precision proof deterministic.
    await server.sql.query(`
      CREATE FUNCTION m5_pin_registration_fraction() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        NEW."RegisteredAt" := date_trunc('second', NEW."RegisteredAt") + interval '0.123456 seconds';
        RETURN NEW;
      END $$;
      CREATE TRIGGER m5_pin_registration_fraction BEFORE INSERT ON registrations
      FOR EACH ROW EXECUTE FUNCTION m5_pin_registration_fraction()
    `);
    try {
      const registration = await server.expect('POST', `${path}/${conference.id}/register`, 201, {
        ...registrationBody, email: 'timestamp-microseconds@example.invalid',
      });
      const { rows: [{ stored }] } = await server.sql.query(
        'SELECT "RegisteredAt"::text AS stored FROM registrations WHERE "Id"=$1', [registration.id],
      );
      expect(stored).toMatch(/\.123456$/);
      expect(registration.registeredAt).toBe(stored.replace(' ', 'T'));
      const [read] = await server.expect('GET', `${path}/${conference.id}/registrations`, 200);
      expect(read.registeredAt).toBe(registration.registeredAt);
    } finally {
      await server.sql.query('DROP TRIGGER m5_pin_registration_fraction ON registrations; DROP FUNCTION m5_pin_registration_fraction()');
    }
  });

  it.each(finiteTimestampCases)('round-trips %s through normalized range checks and PostgreSQL', async (_name, input, stored, wire) => {
    const c = await server.expect('POST', path, 201, { ...conferenceBody, startDate: input, endDate: input });
    const { data: s } = await server.expect('POST', `${path}/${c.id}/sessions`, 201, {
      ...sessionBody, startTime: input, endTime: input,
    });
    expect(c).toMatchObject({ startDate: wire, endDate: wire });
    expect(s).toMatchObject({ startTime: wire, endTime: wire });
    expect((await server.sql.query(`
      SELECT c."StartDate"::text, c."EndDate"::text, s."StartTime"::text, s."EndTime"::text
      FROM conferences c JOIN sessions s ON s."ConferenceId"=c."Id" WHERE c."Id"=$1
    `, [c.id])).rows).toEqual([{ StartDate: stored, EndDate: stored, StartTime: stored, EndTime: stored }]);
  });
});
