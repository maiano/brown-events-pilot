"""Compare complete HTTP graphs and PostgreSQL statements on the isolated test service."""

import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from graph_comparator import canonical, canonical_json, parse_json
from legacy_write_probes import run_probes

TEST_DB = 'ext150_m2c_test'
HOST = '127.0.0.1'
PREFIX = 'M3|%m|%p|%a|%d| '
IDENTITY = """SELECT system_identifier, extract(epoch FROM pg_postmaster_start_time()),
current_setting('server_version_num'), current_database(), coalesce(inet_server_port()::text,'socket')
FROM pg_control_system()"""
HEADER = re.compile(r'^M3\|[^|]+\|(\d+)\|([^|]*)\|([^|]*)\| (.*)$')
STATEMENT = re.compile(r'^LOG:\s+(?:statement|execute [^:]+):\s*(.*)$')
PARAMS = re.compile(r"(\$\d+) = ('(?:[^']|'')*'|NULL)(?:, |$)")
DEPTH_PREFIX = r'System\.Text\.Json\.JsonException: .*maximum allowed depth of 32\..*Path: \$\.'
SESSIONS_DEPTH_DIAGNOSTIC = re.compile(
    DEPTH_PREFIX + r'data\.Speaker\.Sessions\.Room\.Sessions\.Conference\.Registrations\.Attendee\.Registrations\.'
)
LIST_DEPTH_DIAGNOSTIC = re.compile(DEPTH_PREFIX + r'(?:Sessions|Registrations)\.')



def run(args, *, sql=None, env=None):
    result = subprocess.run(args, input=sql, env=env, capture_output=True, text=True, timeout=60)
    if result.returncode:
        # Some clients include connection settings in failures.
        raise RuntimeError(f'{args[0]} {args[1]} failed ({result.returncode})')
    return result.stdout.strip()


class Server:
    def __init__(self):
        self.env = {k: v for k, v in os.environ.items()
                    if not k.startswith('PG') and k not in ('DATABASE_URL', 'SHADOW_DATABASE_URL')}
        self.role = 'ext150_m3_' + secrets.token_hex(6)
        self.password = secrets.token_hex(24)
        self.created = {}
        fields = '|'.join(['{{.Id}}', '{{.Config.Image}}', '{{.State.Running}}',
                           '{{if index .Config.Labels "com.docker.compose.project"}}compose{{else}}standalone{{end}}',
                           '{{json .HostConfig.PortBindings}}', '{{json .Mounts}}',
                           '{{.NetworkSettings.Networks.bridge.IPAddress}}'])
        self.container, image, running, project, ports, mounts, self.bridge = run(
            ['docker', 'inspect', '--type=container', '--format', fields, 'ext150-m2-pg']).split('|')
        volume, = json.loads(mounts)
        if (image != 'postgres:14.24' or running != 'true' or project != 'standalone' or not self.bridge
                or json.loads(ports) != {'5432/tcp': [{'HostIp': HOST, 'HostPort': '55432'}]}
                or volume['Type'] != 'volume' or volume['Destination'] != '/var/lib/postgresql/data'
                or run(['docker', 'port', self.container, '5432/tcp']) != f'{HOST}:55432'
                or run(['docker', 'ps', '-aq', '--no-trunc', '--filter', f'volume={volume["Name"]}']) != self.container):
            raise RuntimeError('Dedicated test PostgreSQL container failed isolation checks')
        self.cluster, db, port = self.admin(IDENTITY).rsplit('|', 2)
        if not self.cluster.endswith('|140024') or db != 'postgres' or port != 'socket':
            raise RuntimeError('Dedicated PostgreSQL socket identity failed validation')

    def admin(self, sql):
        return run(['docker', 'exec', '-i', self.container, 'sh', '-c',
                    'exec env -i PATH=/usr/local/bin:/usr/bin:/bin psql -w -XqAt -v ON_ERROR_STOP=1 '
                    '-h /var/run/postgresql -p 5432 -d postgres -U "$POSTGRES_USER"'], sql=sql)

    def client(self, db, sql, app='m3-control'):
        return run(['psql', '-w', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-h', HOST, '-p', '55432', '-d', db,
                    '-U', self.role], sql=sql, env=dict(
            self.env, PGPASSWORD=self.password, PGAPPNAME=app, PGSSLMODE='disable', PGCONNECT_TIMEOUT='5',
            PGOPTIONS='-c DateStyle=ISO,YMD -c TimeZone=UTC'))

    def verify(self, db):
        if self.client(db, IDENTITY) != self.cluster + f'|{db}|5432':
            raise RuntimeError('Actual PostgreSQL endpoint identity differs from dedicated socket')

    def record(self, db):
        return self.client(TEST_DB, f"SELECT oid, pg_get_userbyid(datdba) FROM pg_database WHERE datname = '{db}'")

    def create(self, template='template0'):
        self.verify(TEST_DB)
        if template != 'template0' and self.record(template) != self.created[template]:
            raise RuntimeError('Fixture template ownership or OID changed')
        db = self.role + '_' + secrets.token_hex(6)
        self.client(TEST_DB, f'CREATE DATABASE "{db}" TEMPLATE "{template}"')
        record = self.record(db)
        if not re.fullmatch(rf'\d+\|{self.role}', record):
            raise RuntimeError('Could not verify newly created database ownership')
        self.created[db] = record
        self.verify(db)
        return db

    def drop(self, db):
        self.verify(TEST_DB)
        if self.record(db) != self.created[db]:
            raise RuntimeError('Refusing to drop fixture with changed OID or owner')
        self.client(TEST_DB, f'DROP DATABASE "{db}"')
        del self.created[db]

    @contextmanager
    def configured(self):
        inventory = 'SELECT datname, oid, datdba FROM pg_database ORDER BY datname'
        existing = self.admin(inventory)
        if self.admin("SELECT source, setting FROM pg_settings WHERE name = 'log_line_prefix'") != 'default|%m [%p]':
            raise RuntimeError('Expected the dedicated server default log prefix')
        self.admin(f"CREATE ROLE {self.role} LOGIN CREATEDB PASSWORD '{self.password}'; GRANT pg_monitor TO {self.role};")
        changed = False
        try:
            self.verify(TEST_DB)
            self.admin(f"ALTER SYSTEM SET log_line_prefix = '{PREFIX}'")
            changed = True
            self.admin('SELECT pg_reload_conf()')
            for _ in range(40):
                if self.admin('SHOW log_line_prefix') == PREFIX.rstrip():
                    break
                time.sleep(0.1)
            else:
                raise RuntimeError('Dedicated server log prefix reload failed')
            print(f'Verified PostgreSQL cluster {self.cluster}', flush=True)
            yield
        finally:
            try:
                for db in list(self.created):
                    self.drop(db)
                self.admin(f'DROP ROLE {self.role}')
                if existing != self.admin(inventory):
                    raise RuntimeError('Pre-existing database inventory changed')
            finally:
                if changed:
                    self.admin('ALTER SYSTEM RESET log_line_prefix')
                    self.admin('SELECT pg_reload_conf()')

    def url(self, db, app, bridge=False):
        endpoint = f'{self.bridge}:5432' if bridge else f'{HOST}:55432'
        return f'postgresql://{self.role}:{self.password}@{endpoint}/{db}?application_name={app}&sslmode=disable'

    def fixture(self, ddl, rows, build):
        db = self.create()
        if build == 'nest':
            run(['node', 'node_modules/prisma/build/index.js', 'migrate', 'deploy'],
                env=dict(self.env, DATABASE_URL=self.url(db, 'm3-migrate')))
            self.client(db, 'BEGIN;\n' + rows + '\nCOMMIT;')
        else:
            run(['docker', 'exec', '-i', self.container, 'env', '-i', 'PATH=/usr/local/bin:/usr/bin:/bin',
                 'psql', '-w', '-XqAt', '-1', '-v', 'ON_ERROR_STOP=1', '-h', '/var/run/postgresql',
                 '-p', '5432', '-d', db, '-U', self.role], sql=ddl + '\n' + rows)
        return db

    def verify_bridge(self, db):
        observed = run(['docker', 'run', '--rm', '-i', '--network', 'bridge', '-e', 'PGPASSWORD', 'postgres:14.24',
                        'psql', '-w', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-h', self.bridge, '-p', '5432',
                        '-U', self.role, '-d', db], sql=IDENTITY, env=dict(self.env, PGPASSWORD=self.password))
        if observed != self.cluster + f'|{db}|5432':
            raise RuntimeError('Docker backend network has an unexpected PostgreSQL endpoint')

    def log(self, since, file):
        with file.open('w') as stream:
            subprocess.run(['docker', 'logs', '--since', since, self.container], stdout=stream,
                           stderr=subprocess.STDOUT, timeout=30, check=True)
        return statements(file.read_text())


def statements(text):
    records = []
    last = None
    for line in text.splitlines():
        header = HEADER.match(line)
        if header:
            pid, app, db, message = header.groups()
            executed = STATEMENT.match(message)
            if executed:
                last = dict(pid=pid, app=app, db=db, sql=executed[1].strip(), params={})
                records.append(last)
            elif last and (pid, app, db) == (last['pid'], last['app'], last['db']) and message.startswith('DETAIL:'):
                last['params'] = dict(PARAMS.findall(message.partition('parameters: ')[2]))
                last = None
            else:
                last = None
        elif last and line.startswith((' ', '\t')):
            last['sql'] += '\n' + line
    for record in records:
        record['sql'] = record['sql'].strip()
    return records


def request(url, method="GET", payload=None):
    data = None if payload is None else json.dumps(payload).encode()
    headers = {} if data is None else {"Content-Type": "application/json"}
    try:
        response = urlopen(Request(url, data=data, headers=headers, method=method), timeout=30)
    except HTTPError as error:
        response = error
    with response:
        return response.status, response.read()


@contextmanager
def backend(server, build, db, app, args, directory):
    with socket.socket() as sock:
        sock.bind((HOST, 0))
        port = sock.getsockname()[1]
    url = f'http://{HOST}:{port}'
    out = directory / 'backend.log'
    legacy = build == 'legacy'
    containerized = legacy or args.nest_image is not None
    docker_args = ['docker', 'run', '-d', '--name', app, '--network', 'bridge']
    if legacy:
        connection = (f'Host={server.bridge};Port=5432;Database={db};Username={server.role};'
                      f'Password={server.password};Application Name={app};Timezone=UTC')
        run([*docker_args, '-p', f'{HOST}:{port}:80',
             '-e', 'ConnectionStrings__DefaultConnection', '-e', 'TZ=UTC', args.legacy_image],
            env=dict(server.env, ConnectionStrings__DefaultConnection=connection))
    elif containerized:
        run([*docker_args, '-p', f'{HOST}:{port}:5000', '-e', 'DATABASE_URL', '-e', 'PORT', '-e', 'TZ=UTC',
             '-w', '/m3', args.nest_image,
             'node', '--import', './test/performance/graph-diagnostics.mjs', 'dist/main.js'],
            env=dict(server.env, DATABASE_URL=server.url(db, app, bridge=True), PORT='5000'))
    else:
        log = out.open('w')
        process = subprocess.Popen(['node', '--import', './test/performance/graph-diagnostics.mjs', 'dist/main.js'],
                                   env=dict(server.env, DATABASE_URL=server.url(db, app), PORT=str(port)),
                                   stdout=log, stderr=subprocess.STDOUT)
    try:
        deadline = time.monotonic() + 35
        ready = '/swagger/v1/swagger.json' if legacy else '/health'
        while time.monotonic() < deadline:
            try:
                if request(url + ready)[0] == 200:
                    break
            except OSError:
                pass
            time.sleep(0.05)
        else:
            raise RuntimeError(f'{build} backend readiness timed out')
        yield url
    finally:
        if containerized:
            try:
                with out.open('w') as log:
                    subprocess.run(['docker', 'logs', app], stdout=log, stderr=subprocess.STDOUT, timeout=30, check=True)
            finally:
                run(['docker', 'rm', '-f', app])
        else:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
            log.close()


def window(records, token, app, db):
    def marker(suffix):
        matches = [i for i, row in enumerate(records) if row['app'] == 'm3-control' and row['db'] == db
                   and row['sql'].rstrip(';') == f"SELECT '{token}_{suffix}'"]
        if len(matches) != 1:
            raise RuntimeError(f'Could not uniquely identify {suffix} marker for {token}')
        return matches[0]
    within = records[marker('begin') + 1:marker('end')]
    if not any(row['db'] == db and row['app'] == 'm3-unrelated' and row['sql'].startswith('SELECT 8675309')
               for row in within):
        raise RuntimeError('Executed unrelated statement missing inside measurement window')
    return [row for row in within if row['app'] == app and row['db'] == db]


def capture(server, url, db, app, path, directory, phase):
    token = f'{app}_{phase}'
    server.client(db, f"SELECT '{token}_begin';")
    start = time.perf_counter()
    status, raw = request(url + path)
    elapsed = (time.perf_counter() - start) * 1000
    # The full read above is the response completion signal.
    server.client(db, 'SELECT 8675309;', 'm3-unrelated')
    server.client(db, f"SELECT '{token}_end';")
    (directory / f'{phase}.json').write_bytes(raw)
    return phase, status, raw, elapsed


def replay(record):
    return re.sub(r'\$\d+', lambda placeholder: record['params'][placeholder[0]], record['sql'].strip().rstrip(';'))


def verify_transaction(statements, business_count):
    sql = [row['sql'].upper().rstrip(';') for row in statements]
    transaction = [statement for statement in sql if statement not in ('RESET ALL', 'DISCARD ALL')]
    if (len(transaction) != business_count + 3
            or transaction[:2] != ['BEGIN', 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ']
            or transaction[-1] != 'COMMIT'
            or len({row['pid'] for row in statements}) != 1):
        raise RuntimeError('Expected one ordered repeatable-read transaction on one backend PID')


def normalize_response(actual, route, legacy):
    if legacy and route == 'sessions':
        actual = dict(actual, data=sorted(actual['data'], key=lambda root: root['id']))
    elif legacy and route in ('conferences', 'registrations', 'speakers'):
        actual = sorted(actual, key=lambda root: root['id'])
    return canonical(actual, legacy=legacy)


def measure(server, args, fixture, variant, build, report, ddl, trials):
    name, route = fixture['name'], fixture['route']
    template = server.fixture(ddl, fixture[variant], build)
    if build == 'legacy' or args.nest_image:
        server.verify_bridge(template)
    expected = canonical_json(canonical(fixture['expected']))
    roots = fixture['roots']
    legacy = build == 'legacy'
    for trial in range(1, trials + 1):
        db = server.create(template)
        server.admin(f"""ALTER DATABASE "{db}" SET log_statement = 'all'""")
        app = f'm3-{build}-{secrets.token_hex(7)}'
        since = datetime.now(timezone.utc).isoformat()
        directory = args.out / f'{route}-{name}-{variant}-{build}-{trial}'
        directory.mkdir()
        with backend(server, build, db, app, args, directory) as url:
            captures = [capture(server, url, db, app, fixture['path'], directory, phase) for phase in ('cold', 'warm')]
        records = server.log(since, directory / 'sql.log')
        backend_log = (directory / 'backend.log').read_text()
        metrics = [parse_json(line.partition(' ')[2]) for line in backend_log.splitlines()
                   if line.startswith('M3_GRAPH ')]
        depth_reference = legacy and route == 'sessions' and name == 'chain-deep'
        expected_depth_error = depth_reference and len(SESSIONS_DEPTH_DIAGNOSTIC.findall(backend_log)) == len(captures)
        if legacy and route in ('conferences', 'speakers') and name == 'chain-deep':
            # Traversal order can encounter the legacy depth cap through either collection.
            expected_depth_error = len(LIST_DEPTH_DIAGNOSTIC.findall(backend_log)) == len(captures)
        cold_body = captures[0][2]
        for index, (phase, status, raw, elapsed) in enumerate(captures):
            attributed = window(records, f'{app}_{phase}', app, db)
            business, housekeeping = [], []
            for row in attributed:
                target = business if re.match(r'^(SELECT|WITH RECURSIVE)\b', row['sql'], re.I) else housekeeping
                target.append(row)
            actual = parse_json(raw) if status == fixture['status'] else None
            normalized = normalize_response(actual, route, legacy) if actual is not None else None
            normalized_json = canonical_json(normalized)
            matches = status == fixture['status'] and normalized_json == expected
            depth_error = expected_depth_error and status == 500 and not raw
            replay_queries = [replay(row) for row in business]
            counts = server.client(db, '\n'.join(
                f'SELECT count(*) FROM ({statement}) AS replay;' for statement in replay_queries), 'm3-replay')
            counts = [int(line) for line in counts.splitlines()]
            summary = dict(route=route, path=fixture['path'], fixture=name, variant=variant, build=build, trial=trial,
                           phase=phase, status=status, bytes=len(raw), elapsedMs=round(elapsed, 3), roots=roots,
                           match=matches, depthError=depth_error, businessSelects=len(business), rows=counts,
                           bodyDigest=sha256(raw).hexdigest(),
                           housekeeping=[row['sql'] for row in housekeeping],
                           pids=sorted({row['pid'] for row in attributed}))
            if matches:
                summary['graphDigest'] = sha256(normalized_json.encode()).hexdigest()
            if index < len(metrics):
                summary['graph'] = metrics[index]
            report.write(json.dumps(summary) + '\n')
            report.flush()
            print(f'{directory.name}/{phase}: HTTP {status}, {len(business)} SELECT, {len(raw)} bytes, match={matches}',
                  flush=True)
            if not (depth_error if depth_reference else matches or depth_error):
                raise RuntimeError(f'Concrete graph/status disagreement at {directory.name}/{phase}')
            if not legacy:
                if raw != cold_body:
                    raise RuntimeError(f'Nest response changed after request history at {directory.name}/{phase}')
                expected_rows = [roots, fixture['reachable']] if roots else [0]
                if counts != expected_rows:
                    raise RuntimeError(f'Unexpected Nest SQL result rows at {directory.name}/{phase}')
                verify_transaction(attributed, len(expected_rows))
                if fixture['status'] == 404:
                    valid_metrics = not metrics
                else:
                    valid_metrics = (len(metrics) == len(captures) and metrics[index]['rootRows'] == roots
                                     and metrics[index]['graphRows'] == fixture['reachable'])
                if not valid_metrics:
                    raise RuntimeError(f'Unexpected Nest materializer evidence at {directory.name}/{phase}')
                if trial == 1 and phase == 'cold' and variant == 'forward' and name in ('chain-deep', 'dense'):
                    for number, statement in enumerate(replay_queries, 1):
                        plan = server.client(db, f'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) {statement};', 'm3-plan')
                        (directory / f'plan-{number}.json').write_text(plan + '\n')
        server.drop(db)
    server.drop(template)


def verify_empty_conference_startup(server, args, fixture, ddl):
    directory = args.out / 'legacy-empty-conferences-startup'
    directory.mkdir()
    db = server.fixture(ddl, fixture['forward'], 'legacy')
    server.verify_bridge(db)
    count = 'SELECT count(*) FROM public.conferences'
    before = int(server.client(db, count))
    with backend(server, 'legacy', db, f'm3-seed-{secrets.token_hex(7)}', args, directory) as url:
        after = int(server.client(db, count))
        status, raw = request(url + fixture['path'])
    (directory / 'response.json').write_bytes(raw)
    if before != 0 or after <= 0 or status != 200 or len(parse_json(raw)) != after:
        raise RuntimeError('Legacy empty-conference startup exclusion could not be reproduced')
    (directory / 'startup.json').write_text(json.dumps(dict(before=before, after=after, status=status)) + '\n')
    server.drop(db)
    print(f'Legacy startup changed empty conference roots from {before} to {after}', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--legacy-image', required=True)
    parser.add_argument('--nest-image', help='Image containing the compiled Nest app and diagnostic preload in /m3')
    parser.add_argument('--suite', choices=['sessions', 'all-lists', 'read-details', 'legacy-write-probes'], default='sessions')
    parser.add_argument('--sessions-cold-trials', type=int)
    parser.add_argument('--cold-trials', type=int)
    parser.add_argument('--route', action='append', help='Restrict diagnostic runs to named routes')
    parser.add_argument('--warm-repeats', type=int, choices=[1], default=1)
    parser.add_argument('--case', action='append')
    parser.add_argument('--variant', action='append', choices=['forward', 'reversed'])
    parser.add_argument('--build', action='append', choices=['legacy', 'nest'])
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    args.out = args.out.resolve()
    cold_trials = args.cold_trials if args.cold_trials is not None else (5 if args.suite == 'sessions' else 3)
    sessions_trials = args.sessions_cold_trials if args.sessions_cold_trials is not None else (
        cold_trials if args.suite == 'sessions' else 5)
    if args.out.is_relative_to(Path.cwd().parent) or min(cold_trials, sessions_trials) < 1:
        parser.error('Use a new artifact directory outside Git and at least one trial')
    args.out.mkdir()
    if args.nest_image and run(['docker', 'run', '--rm', '--network', 'none', args.nest_image,
                                'node', '--version']) != 'v24.22.3':
        parser.error('The Nest measurement image must use Node 24.22.3')
    ddl = Path('../docs/specs/EXT-150/evidence/schema-only.sql').read_text()
    server = Server()
    if args.suite == 'legacy-write-probes':
        with server.configured():
            run_probes(server, args, ddl, backend, request)
        return
    fixtures = parse_json(run(['node', 'dist-test/test/fixtures/graph-fixtures.js', args.suite]))
    builds = args.build or (('nest',) if args.suite == 'read-details' else ('legacy', 'nest'))
    cases = [fixture for fixture in fixtures if (not args.case or fixture['name'] in args.case)
             and (not args.route or fixture['route'] in args.route)]
    if not cases:
        parser.error('No fixture matches the requested routes and cases')
    if args.suite == 'all-lists':
        # Verify newly ported selectors before the longer, previously approved sessions matrix.
        cases.sort(key=lambda fixture: fixture['route'] == 'sessions')
    by_case = {(fixture['route'], fixture['name']): fixture for fixture in cases}
    schedule = []
    for route, name in by_case:
        trials = sessions_trials if route == 'sessions' else cold_trials
        for variant in args.variant or ('forward', 'reversed'):
            for build in builds:
                excluded = build == 'legacy' and route == 'conferences' and name == 'roots-0'
                schedule.append(dict(
                    route=route, fixture=name, variant=variant, build=build, requested=trials,
                    scheduled=0 if excluded else trials,
                    limitation='Legacy startup inserts demo conferences' if excluded else None,
                ))
    (args.out / 'schedule.json').write_text(json.dumps(schedule, indent=2) + '\n')
    with server.configured(), (args.out / 'trials.jsonl').open('w') as report:
        for entry in schedule:
            fixture = by_case[entry['route'], entry['fixture']]
            if entry['scheduled']:
                measure(server, args, fixture, entry['variant'], entry['build'], report, ddl, entry['scheduled'])
            elif entry['variant'] == 'forward':
                verify_empty_conference_startup(server, args, fixture, ddl)
    trial_rows = [parse_json(line) for line in (args.out / 'trials.jsonl').read_text().splitlines()]
    for entry in schedule:
        pairs = [row for row in trial_rows if all(row[key] == entry[key] for key in ('route', 'fixture', 'build', 'variant'))]
        for phase in ('cold', 'warm'):
            if sum(row['phase'] == phase for row in pairs) != entry['scheduled']:
                raise RuntimeError(f'Unexpected completed trial count for {entry}, {phase}')
    for fixture in cases:
        name, route = fixture['name'], fixture['route']
        rows = [row for row in trial_rows if (row['route'], row['fixture']) == (route, name)]
        digests = {row['graphDigest'] for row in rows if row['match']}
        if len(digests) > 1:
            raise RuntimeError(f'Normalized complete HTTP responses diverged for {route}/{name}')
        bodies = {row['bodyDigest'] for row in rows if row['build'] == 'nest'}
        if len(bodies) > 1:
            raise RuntimeError(f'Nest response bytes varied across histories or insertion orders for {route}/{name}')


if __name__ == '__main__':
    main()
