import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { prepareTestRun } from '../support/test-database.js';

const { spawn, connect, query, end } = vi.hoisted(() => ({
  spawn: vi.fn(), connect: vi.fn(), query: vi.fn(), end: vi.fn(),
}));

vi.mock('node:child_process', () => ({ spawnSync: spawn }));
vi.mock('pg', () => ({
  Client: class {
    private readonly database: string;

    constructor({ connectionString }: { connectionString: string }) {
      this.database = new URL(connectionString).pathname.slice(1);
    }

    connect() { return connect(this.database); }
    end() { return end(); }
    query(statement: string, values?: string[]) { return query(this.database, statement, values); }
  },
}));

const provisioning = 'ext150_m2c_test';
const baseUrl = 'postgresql://fixture:placeholder@127.0.0.1:55432';
const containerId = 'a'.repeat(64);
const cluster = { system: '7711850390501732388', started: '1795555092.289777', version: '140024' };
const owner = { oid: '20001', owned: true };
const result = (stdout: string) => ({ status: 0, stdout, stderr: '' });

function expectNoMutation() {
  expect(query.mock.calls.filter(([, sql]) => /^\s*(CREATE|DROP) DATABASE/.test(sql))).toEqual([]);
  expect(spawn.mock.calls.filter(([command, args]) =>
    command === process.execPath || args.includes('pg_dump') || (args.includes('-i') && args.includes('psql')),
  )).toEqual([]);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('CI_POSTGRES_CONTAINER_ID', undefined);
  vi.stubEnv('DATABASE_URL', `${baseUrl}/${provisioning}`);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  spawn.mockImplementation((_, args: string[]) => {
    switch (args[0]) {
      case 'inspect': return result([
        containerId, 'postgres:14.24', 'true', 'standalone', '{"5432/tcp":[{"HostIp":"127.0.0.1","HostPort":"55432"}]}',
        '[{"Type":"volume","Name":"test-volume","Destination":"/var/lib/postgresql/data"}]',
      ].join('|'));
      case 'port': return result('127.0.0.1:55432');
      case 'ps': return result(containerId);
      case 'exec': return result(`${cluster.system}|${cluster.started}|${cluster.version}`);
      default: return result('');
    }
  });
  query.mockImplementation(async (db: string, sql: string) => ({
    rows: sql.includes('pg_control_system')
      ? [{ ...cluster, ...owner, db, port: 5432 }] : [owner],
  }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it.each(['healthy', 'starting'])('checks the CI service ID, label and %s state before allowing access', async (health) => {
  vi.stubEnv('CI_POSTGRES_CONTAINER_ID', containerId);
  vi.stubEnv('DATABASE_URL', 'postgresql://fixture:placeholder@127.0.0.1:55433/ext150_m7_ci');
  const docker = spawn.getMockImplementation()!;
  spawn.mockImplementation((command, args: string[]) => {
    if (args[0] === 'inspect') return result([
      containerId, 'postgres:14.24', 'true', 'standalone', '{"5432/tcp":[{"HostIp":"127.0.0.1","HostPort":"55433"}]}',
      '[{"Type":"volume","Name":"test-volume","Destination":"/var/lib/postgresql/data"}]',
      'ext150-ci-postgres', health,
    ].join('|'));
    if (args[0] === 'port') return result('127.0.0.1:55433');
    return docker(command, args);
  });
  if (health === 'healthy') {
    await prepareTestRun();
    expect(connect).toHaveBeenCalledWith('ext150_m7_ci');
  } else {
    await expect(prepareTestRun()).rejects.toThrow('requires the exact healthy PostgreSQL service');
    expect(connect).not.toHaveBeenCalled();
  }
  expect(spawn.mock.calls[0]?.[1].at(-1)).toBe(containerId);
  expectNoMutation();
});

it.each(['ext150_target', 'ext150_migration_dev', 'ext150_m2b_timestamps'])(
  'rejects retained database %s before contacting Docker or PostgreSQL', async (database) => {
    vi.stubEnv('DATABASE_URL', `${baseUrl}/${database}`);
    await expect(prepareTestRun()).rejects.toThrow('must name the test provisioning database');
    expect(spawn).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    expectNoMutation();
  },
);

it('rejects an unexpected database name returned by a matching PostgreSQL cluster', async () => {
  query.mockResolvedValueOnce({ rows: [{ ...cluster, db: 'unexpected', port: 5432 }] });
  await expect(prepareTestRun()).rejects.toThrow('does not match the dedicated PostgreSQL cluster and database');
  expectNoMutation();
});

it('rejects a different system identifier even with a matching database, port and postmaster time', async () => {
  query.mockResolvedValueOnce({ rows: [{ ...cluster, system: '42', db: provisioning, port: 5432 }] });
  await expect(prepareTestRun()).rejects.toThrow('does not match the dedicated PostgreSQL cluster and database');
  expectNoMutation();
});

it('rejects a different postmaster even with a matching system identifier', async () => {
  query.mockResolvedValueOnce({ rows: [{ ...cluster, started: '1795555093.289777', db: provisioning, port: 5432 }] });
  await expect(prepareTestRun()).rejects.toThrow('does not match the dedicated PostgreSQL cluster and database');
  expectNoMutation();
});

it('rejects an unreadable cluster identity before provisioning', async () => {
  query.mockRejectedValueOnce(new Error('permission denied'));
  await expect(prepareTestRun()).rejects.toThrow('Could not read the live PostgreSQL cluster identity');
  expectNoMutation();
});

it('rejects a wrong runtime Docker port mapping before connecting', async () => {
  const docker = spawn.getMockImplementation()!;
  spawn.mockImplementation((command, args) => args[0] === 'port' ? result('127.0.0.1:55433') : docker(command, args));
  await expect(prepareTestRun()).rejects.toThrow('Unexpected published PostgreSQL port');
  expect(connect).not.toHaveBeenCalled();
  expectNoMutation();
});

it.each([
  'postgresql://fixture:placeholder@127.0.0.2:55432/ext150_m2c_test',
  'postgresql://fixture:placeholder@127.0.0.1/ext150_m2c_test',
  `${baseUrl}/${provisioning}?host=/var/run/postgresql`,
])('rejects an unverified endpoint before contacting Docker or PostgreSQL', async (endpoint) => {
  vi.stubEnv('DATABASE_URL', endpoint);
  await expect(prepareTestRun()).rejects.toThrow('Provide a verified test DATABASE_URL endpoint');
  expect(spawn).not.toHaveBeenCalled();
  expect(connect).not.toHaveBeenCalled();
  expectNoMutation();
});

it('leaves an existing database alone if CREATE fails', async () => {
  const run = await prepareTestRun();
  query.mockImplementation(async (db: string, statement: string) => {
    if (statement.startsWith('CREATE DATABASE')) throw new Error('database already exists');
    return { rows: [{ ...cluster, ...owner, db, port: 5432 }] };
  });

  await expect(run.create('schema')).rejects.toThrow('database already exists');
  await run.dispose();
  expect(query.mock.calls.some(([, sql]) => sql.startsWith('DROP DATABASE'))).toBe(false);
  expect(spawn.mock.calls.some(([command]) => command === process.execPath)).toBe(false);
});

it('rejects a caller-supplied database name before provisioning', async () => {
  const run = await prepareTestRun();
  await expect(run.create('ext150_target' as never)).rejects.toThrow('Unknown disposable database scenario');
  await run.dispose();
  expectNoMutation();
});

it('refuses to migrate when the new fixture connection reaches a different cluster', async () => {
  const run = await prepareTestRun();
  const read = query.getMockImplementation()!;
  query.mockImplementation((db, sql, values) => db === provisioning ? read(db, sql, values) :
    Promise.resolve({ rows: [{ ...cluster, ...owner, system: '42', db, port: 5432 }] }),
  );

  await expect(run.create('schema')).rejects.toThrow('does not match the dedicated PostgreSQL cluster and database');
  expect(spawn.mock.calls.some(([command]) => command === process.execPath)).toBe(false);
  await run.dispose();
});

it.each([
  ['changed OID', { ...owner, oid: '20002' }],
  ['changed owner', { ...owner, owned: false }],
])('refuses cleanup for a fixture with a %s before any DROP', async (_, changed) => {
  const run = await prepareTestRun();
  await run.create('schema', 'empty');
  const read = query.getMockImplementation()!;
  query.mockImplementation((db, sql, values) =>
    values?.length ? Promise.resolve({ rows: [changed] }) : read(db, sql, values),
  );

  await expect(run.dispose()).rejects.toThrow('fixture OID or owner changed');
  expect(query.mock.calls.some(([, sql]) => sql.startsWith('DROP DATABASE'))).toBe(false);
});

it('rechecks the cluster before cleanup and refuses to issue DROP on a mismatch', async () => {
  const run = await prepareTestRun();
  await run.create('schema', 'empty');
  query.mockResolvedValueOnce({ rows: [{ ...cluster, system: '42', db: provisioning, port: 5432 }] });

  await expect(run.dispose()).rejects.toThrow('does not match the dedicated PostgreSQL cluster and database');
  expect(query.mock.calls.some(([, sql]) => sql.startsWith('DROP DATABASE'))).toBe(false);
});

it('uses verified endpoints for child processes and only drops this run’s recorded fixture', async () => {
  vi.stubEnv('SHADOW_DATABASE_URL', 'postgresql://unverified/shadow');
  vi.stubEnv('PGHOST', 'unverified');
  vi.stubEnv('PGPORT', '5439');
  const run = await prepareTestRun();
  const fixture = await run.create('adoption', 'empty');
  const name = new URL(fixture.connectionString).pathname.slice(1);
  fixture.restore('-- trusted fixture');
  fixture.dump('schema');
  fixture.prisma('deploy');
  await run.dispose();

  expect(name).toMatch(/^ext150_m2_adoption_[0-9a-f]{32}$/);
  expect(query.mock.calls.filter(([, sql]) => /^DROP DATABASE/.test(sql))).toEqual([
    [provisioning, `DROP DATABASE "${name}"`, undefined],
  ]);
  for (const program of ['psql', 'pg_dump']) {
    expect(spawn).toHaveBeenCalledWith('docker', [
      'exec', '-i', containerId, 'env', '-i', 'PATH=/usr/local/bin:/usr/bin:/bin',
      program, '-w', '-h', '/var/run/postgresql', '-p', '5432', '-U', 'fixture', '-d', name,
      ...(program === 'psql' ? ['-X', '-q', '-1', '-v', 'ON_ERROR_STOP=1'] : ['--no-owner', '--no-privileges', '--schema-only']),
    ], expect.any(Object));
  }
  expect(spawn).toHaveBeenCalledWith(process.execPath, [
    'node_modules/prisma/build/index.js', 'migrate', 'deploy',
  ], expect.objectContaining({ env: expect.objectContaining({ DATABASE_URL: fixture.connectionString }) }));
  for (const key of ['SHADOW_DATABASE_URL', 'PGHOST', 'PGPORT']) {
    expect(fixture.environment).not.toHaveProperty(key);
  }
});
