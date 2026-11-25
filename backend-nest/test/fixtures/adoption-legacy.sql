-- Rehearse allocation beyond imported history. Every fixture insert omits Id.
ALTER SEQUENCE public."attendees_Id_seq" RESTART WITH 410;
ALTER SEQUENCE public."conferences_Id_seq" RESTART WITH 120;
ALTER SEQUENCE public."registrations_Id_seq" RESTART WITH 610;
ALTER SEQUENCE public."rooms_Id_seq" RESTART WITH 310;
ALTER SEQUENCE public."sessions_Id_seq" RESTART WITH 510;
ALTER SEQUENCE public."speakers_Id_seq" RESTART WITH 210;

INSERT INTO public.attendees ("FirstName", "LastName", "Email") VALUES
  ('Alia', 'Legacy', 'alia@example.test'), ('Ivo', 'Legacy', 'Alia@example.test');
INSERT INTO public.conferences ("Title", "Description", "StartDate", "EndDate", "Status", "MaxAttendees") VALUES
  ('Legacy North', 'Imported', '2025-02-03 08:00:00.123456', '2025-02-03 18:00:00.654321', 'archived-CUSTOM', 50),
  ('Legacy South', NULL, '2025-03-04 08:00:00.234567', '2025-03-04 18:00:00.765432', 'On Hold', NULL);
INSERT INTO public.rooms ("Name", "Capacity", "Location") VALUES ('Legacy room', 25, 'Annex');
INSERT INTO public.speakers ("FirstName", "LastName", "Bio") VALUES ('Ren', 'Legacy', 'Archive speaker');
INSERT INTO public.sessions ("Title", "StartTime", "EndTime", "Capacity", "ConferenceId", "SpeakerId", "RoomId") VALUES
  ('Linked session', '2025-02-03 09:00:00.345678', '2025-02-03 10:00:00.456789', 20, 120, 210, 310),
  ('Optional links absent', '2025-03-04 09:00:00.567891', '2025-03-04 10:00:00.678912', 10, 121, NULL, NULL);
INSERT INTO public.registrations ("RegisteredAt", "Status", "ConferenceId", "AttendeeId") VALUES
  ('2025-01-01 10:00:00.789123', 'legacy-CheckedIn', 120, 410),
  ('2025-01-02 10:00:00.891234', 'MANUAL HOLD', 121, 410),
  ('2025-01-03 10:00:00.912345', 'historic', 120, 411);

-- Reserve a gap and leave one sequence in the is_called=false state.
ALTER SEQUENCE public."conferences_Id_seq" RESTART WITH 140;
