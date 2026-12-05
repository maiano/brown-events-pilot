-- Seed linked historical rows with both sentinel polarities in every column.
WITH fixture_attendees AS (
  INSERT INTO public.attendees ("FirstName", "LastName", "Email")
  VALUES ('Historical', 'Positive', $1 || '-positive@example.test'),
         ('Historical', 'Negative', $1 || '-negative@example.test')
  RETURNING "Id", "LastName"
), fixture_conferences AS (
  INSERT INTO public.conferences ("Title", "Status", "StartDate", "EndDate")
  VALUES ($1 || '-Positive', 'UPCOMING', 'infinity', '-infinity'),
         ($1 || '-Negative', 'UPCOMING', '-infinity', 'infinity')
  RETURNING "Id", "Title", "StartDate", "EndDate"
), fixture_sessions AS (
  INSERT INTO public.sessions ("ConferenceId", "Title", "Capacity", "StartTime", "EndTime")
  SELECT "Id", "Title", 1, "EndDate", "StartDate" FROM fixture_conferences
)
INSERT INTO public.registrations ("ConferenceId", "AttendeeId", "Status", "RegisteredAt")
SELECT c."Id", a."Id", 'CONFIRMED', c."StartDate"
FROM fixture_conferences AS c
JOIN fixture_attendees AS a ON c."Title" = $1 || '-' || a."LastName"
RETURNING "ConferenceId" AS "conferenceId";
