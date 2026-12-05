"""Record the existing legacy write behavior for the approved M3 probes."""

import json
from pathlib import Path
import secrets

from graph_comparator import parse_json

CONFERENCE = '/api/conferences/'
SESSION = '/api/sessions/201'
REGISTRATIONS = CONFERENCE + '102/registrations'
SESSION_UPDATE = dict(
    title='Updated Session A', startTime='2026-12-10T10:00:00.123456',
    endTime='2026-12-10T11:00:00.654321', capacity=19, speakerId=302, roomId=402,
)
PROBES = (
    ('registration', 'POST', CONFERENCE + '102/register',
     dict(firstName='Submitted', lastName='Name', email='shared@example.invalid'),
     [CONFERENCE + '101', CONFERENCE + '102'], [REGISTRATIONS, CONFERENCE + '101/registrations']),
    ('conference-put', 'PUT', CONFERENCE + '101',
     dict(title='Updated Conference A', startDate='2026-12-10T09:00:00.123456',
          endDate='2026-12-10T18:00:00.654321', status='active'),
     [CONFERENCE + '101'], [CONFERENCE + '101']),
    ('session-put', 'PUT', SESSION, SESSION_UPDATE, [SESSION], [SESSION]),
)
SNAPSHOT = """SELECT jsonb_build_object(
  'conferences', (SELECT jsonb_agg(to_jsonb(c) ORDER BY "Id") FROM conferences c),
  'sessions', (SELECT jsonb_agg(to_jsonb(s) ORDER BY "Id") FROM sessions s),
  'registrations', (SELECT jsonb_agg(to_jsonb(r) ORDER BY "Id") FROM registrations r),
  'attendees', (SELECT jsonb_agg(to_jsonb(a) ORDER BY "Id") FROM attendees a));"""


def run_probes(server, args, ddl, backend, request):
    fixture = Path('test/fixtures/legacy-write-fixtures.sql').read_text()
    for name, method, route, update, prime, follow in PROBES:
        for history in ('cold', 'primed'):
            directory = args.out / f'{name}-{history}'
            directory.mkdir()
            db = server.fixture(ddl, fixture, 'legacy')
            server.verify_bridge(db)
            http = []

            def read_or_write(url, label, path, verb='GET', payload=None):
                status, raw = request(url + path, verb, payload)
                (directory / f'{label}.json').write_bytes(raw)
                http.append(dict(label=label, path=path, method=verb, status=status, bytes=len(raw)))
                if status != 200:
                    raise RuntimeError(f'{name}/{history}/{label}: HTTP {status}')
                parse_json(raw)

            def snapshot(label):
                (directory / f'{label}.json').write_text(server.client(db, SNAPSHOT) + '\n')

            def process(label):
                logs = directory / label
                logs.mkdir()
                return backend(server, 'legacy', db, f'm3-probe-{secrets.token_hex(7)}', args, logs)

            snapshot('before')
            with process('write-process') as url:
                if history == 'primed':
                    for index, path in enumerate(prime):
                        read_or_write(url, f'prime-{index}', path)
                read_or_write(url, 'write', route, method, update)
                for index, path in enumerate(follow):
                    read_or_write(url, f'same-process-get-{index}', path)
            snapshot('after')
            with process('read-process') as url:
                for index, path in enumerate(follow):
                    read_or_write(url, f'fresh-process-get-{index}', path)
                if name == 'session-put':
                    cleared = dict(SESSION_UPDATE, title='Cleared Session A', speakerId=None, roomId=None)
                    read_or_write(url, 'clear-write', route, method, cleared)
                    read_or_write(url, 'clear-get', route)
            if name == 'session-put':
                snapshot('cleared')
                with process('clear-process') as url:
                    read_or_write(url, 'clear-fresh-process-get', route)
            (directory / 'http.json').write_text(json.dumps(http, indent=2) + '\n')
            server.drop(db)
            print(f'{name}/{history}: recorded {len(http)} HTTP 200 responses and SQL snapshots', flush=True)
