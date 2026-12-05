INSERT INTO public.conferences ("Id", "Title", "StartDate", "EndDate", "Status")
VALUES (101, 'Conference A', '2026-12-10 09:00:00.123456', '2026-12-10 18:00:00.654321', 'UPCOMING'),
       (102, 'Conference B', '2026-12-11 09:00:00.123456', '2026-12-11 18:00:00.654321', 'UPCOMING');

INSERT INTO public.speakers ("Id", "FirstName", "LastName")
VALUES (301, 'Previous', 'Speaker'), (302, 'Replacement', 'Speaker');

INSERT INTO public.rooms ("Id", "Name", "Capacity")
VALUES (401, 'Previous Room', 20), (402, 'Replacement Room', 30);

INSERT INTO public.attendees ("Id", "FirstName", "LastName", "Email")
VALUES (501, 'Original', 'Attendee', 'shared@example.invalid'),
       (502, 'Other', 'Attendee', 'other@example.invalid');

INSERT INTO public.sessions ("Id", "Title", "StartTime", "EndTime", "Capacity", "ConferenceId", "SpeakerId", "RoomId")
VALUES (201, 'Session A', '2026-12-10 10:00:00.123456', '2026-12-10 11:00:00.654321', 10, 101, 301, 401),
       (202, 'Session B', '2026-12-11 10:00:00.123456', '2026-12-11 11:00:00.654321', 10, 102, 302, 402),
       (203, 'Session Without Links', '2026-12-10 12:00:00', '2026-12-10 13:00:00', 10, 101, NULL, NULL);

INSERT INTO public.registrations ("Id", "RegisteredAt", "Status", "ConferenceId", "AttendeeId")
VALUES (601, '2026-11-10 15:00:00.123456', 'CONFIRMED', 101, 501),
       (602, '2026-11-11 16:00:00.654321', 'CONFIRMED', 102, 502);
