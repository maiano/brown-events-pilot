import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

const container = 'ext150-m2-pg';
const host = '127.0.0.1';
const publishedPort = 55432;
const ciPublishedPort = 55433;
const serverPort = 5432;
const socketPath = '/var/run/postgresql';
const provisioningDatabase = 'ext150_m2c_test';
const ciDatabase = 'ext150_m7_ci';
const version = '140024';
export const initialMigration = '20261124212457_init';

const scenarios = ['schema', 'timestamps', 'fresh', 'concurrent', 'rollback', 'occupied', 'adoption', 'graph'] as const;
type Scenario = typeof scenarios[number];
type Identity = { system: string; started: string; version: string };
type DatabaseRecord = { oid: string; owned: boolean };
type SqlIdentity = Identity & DatabaseRecord & { db: string; port: number };
const identitySql = `
  SELECT system_identifier::text AS system,
         extract(epoch FROM pg_postmaster_start_time())::text AS started,
         current_setting('server_version_num') AS version
  FROM pg_catalog.pg_control_system()
`;

function run(command: string, args: string[], action: string, options?: { input?: string; env?: NodeJS.ProcessEnv }) {
  const result = spawnSync(command, args, {
    ...options, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 30_000,
  });
  if (result.status !== 0) {
    const status = result.status ?? result.error?.name ?? result.signal;
    throw new Error(`${action} failed (${status ?? 'unknown status'})`);
  }
  return result.stdout;
}

function verifiedContainer(service: string, port: number, ci: boolean) {
  // Inspect only the fields needed for isolation. Container environment can contain credentials.
  const fields = [
    '{{.Id}}', '{{.Config.Image}}', '{{.State.Running}}',
    '{{if index .Config.Labels "com.docker.compose.project"}}compose{{else}}standalone{{end}}',
    '{{json .HostConfig.PortBindings}}', '{{json .Mounts}}',
  ];
  if (ci) fields.push('{{index .Config.Labels "brownevents.test-purpose"}}', '{{.State.Health.Status}}');
  const inspect = run('docker', ['inspect', '--type=container', '--format', fields.join('|'), service], 'Inspect PostgreSQL test container');
  const [id, image, running, project, ports, mounts, purpose, health] = inspect.trim().split('|');
  const [dataMount, ...otherMounts]: Array<{ Type: string; Destination: string; Name: string }> = JSON.parse(mounts);
  const expectedPorts = `{"5432/tcp":[{"HostIp":"${host}","HostPort":"${port}"}]}`;
  if (!/^[0-9a-f]{64}$/.test(id) || image !== 'postgres:14.24' || running !== 'true' ||
      project !== 'standalone' || ports !== expectedPorts || dataMount?.Type !== 'volume' ||
      dataMount.Destination !== '/var/lib/postgresql/data' || !dataMount.Name || otherMounts.length !== 0) {
    throw new Error('Database tests require the dedicated PostgreSQL 14.24 container and its loopback binding');
  }
  if (ci && (id !== service || purpose !== 'ext150-ci-postgres' || health !== 'healthy')) {
    throw new Error('CI requires the exact healthy PostgreSQL service with the disposable-test label');
  }
  const published = run('docker', ['port', id, `${serverPort}/tcp`], 'Verify the published PostgreSQL port');
  if (published.trim() !== `${host}:${port}`) throw new Error('Unexpected published PostgreSQL port');

  const volumeUsers = run('docker', ['ps', '-aq', '--no-trunc', '--filter', `volume=${dataMount.Name}`], 'Verify the disposable PostgreSQL volume');
  if (volumeUsers.trim() !== id) throw new Error('The test volume must belong exclusively to the dedicated container');

  const identity = run('docker', ['exec', id, 'sh', '-c',
    'exec env -i PATH=/usr/local/bin:/usr/bin:/bin psql -w -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -h "$1" -p "$2" -d postgres -c "$3"',
    'sh', socketPath, String(serverPort), identitySql,
  ], 'Read the dedicated PostgreSQL cluster identity');
  const [system, started, actualVersion, ...extra] = identity.trim().split('|');
  if (!/^\d+$/.test(system) || !/^\d+\.\d+$/.test(started) || actualVersion !== version || extra.length) {
    throw new Error('Could not verify the dedicated PostgreSQL cluster identity');
  }
  return { id, identity: { system, started, version } };
}

function provisioningUrl(port: number, database: string): URL {
  const url = URL.parse(process.env.DATABASE_URL ?? '');
  if (!url || !['postgresql:', 'postgres:'].includes(url.protocol) ||
      url.hostname !== host || url.port !== String(port) ||
      !url.username || !url.password || !['', '?schema=public'].includes(url.search) || url.hash) {
    throw new Error(`Provide a verified test DATABASE_URL endpoint on ${host}:${port}`);
  }
  if (url.pathname !== `/${database}`) {
    throw new Error(`DATABASE_URL must name the test provisioning database ${database}`);
  }
  try {
    decodeURIComponent(url.username);
    decodeURIComponent(url.password);
  } catch {
    throw new Error('Invalid credential encoding in test DATABASE_URL');
  }
  url.searchParams.set('sslmode', 'disable');
  url.searchParams.set('options', '-c DateStyle=ISO,YMD -c TimeZone=UTC');
  return url;
}

async function databaseRecord(sql: Client, database: string) {
  const { rows: [record] } = await sql.query<DatabaseRecord>(`
    SELECT oid::text, pg_get_userbyid(datdba) = current_user AS owned
    FROM pg_catalog.pg_database WHERE datname = $1
  `, [database]);
  return record;
}

export async function prepareTestRun() {
  const ciService = process.env.CI_POSTGRES_CONTAINER_ID;
  if (ciService !== undefined && !/^[0-9a-f]{64}$/.test(ciService)) {
    throw new Error('CI_POSTGRES_CONTAINER_ID must be the full PostgreSQL service ID');
  }
  const provisioner = ciService ? ciDatabase : provisioningDatabase;
  const port = ciService ? ciPublishedPort : publishedPort;
  const url = provisioningUrl(port, provisioner);
  const { id, identity } = verifiedContainer(ciService ?? container, port, ciService !== undefined);
  const runId = randomUUID().replaceAll('-', '');
  const created = new Map<string, { oid: string; sql?: Client }>();

  function databaseUrl(database: string) {
    const target = new URL(url);
    target.pathname = `/${database}`;
    return target.href;
  }

  async function connect(database: string, oid?: string) {
    const sql = new Client({ connectionString: databaseUrl(database), connectionTimeoutMillis: 5000 });
    try {
      await sql.connect();
      let server: SqlIdentity | undefined;
      try {
        const { rows } = await sql.query<SqlIdentity>(`
          SELECT cluster.*, current_database() AS db, inet_server_port() AS port,
                 d.oid::text, pg_get_userbyid(d.datdba) = current_user AS owned
          FROM (${identitySql}) cluster
          JOIN pg_catalog.pg_database d ON d.datname = current_database()
        `);
        [server] = rows;
      } catch {
        throw new Error('Could not read the live PostgreSQL cluster identity. The test login requires pg_monitor.');
      }
      if (!server || server.db !== database || server.port !== serverPort || server.version !== identity.version ||
          server.system !== identity.system || server.started !== identity.started) {
        throw new Error('The SQL endpoint does not match the dedicated PostgreSQL cluster and database');
      }
      if (oid !== undefined && (server.oid !== oid || !server.owned)) {
        throw new Error('The fixture database does not match the recorded OID and owner');
      }
      return sql;
    } catch (error) {
      await sql.end();
      throw error;
    }
  }

  const entry = await connect(provisioner);
  await entry.end();
  console.info(`M2 PostgreSQL verified: cluster ${identity.system}, postmaster ${identity.started}, run ${runId}`);

  return {
    async create(scenario: Scenario, setup: 'migrated' | 'empty' = 'migrated') {
      if (!scenarios.includes(scenario)) throw new Error('Unknown disposable database scenario');
      const database = `ext150_m2_${scenario}_${randomUUID().replaceAll('-', '')}`;
      const provisioning = await connect(provisioner);
      try {
        await provisioning.query(`CREATE DATABASE "${database}" TEMPLATE template0`);
        const record = await databaseRecord(provisioning, database);
        if (!record?.owned || !/^\d+$/.test(record.oid)) {
          throw new Error(`Could not record ownership of newly created fixture ${database}`);
        }
        created.set(database, { oid: record.oid });
        console.info(`M2 database created: ${database} (OID ${record.oid}, run ${runId})`);
      } finally {
        await provisioning.end();
      }

      const record = created.get(database)!;
      const sql = await connect(database, record.oid);
      record.sql = sql;
      const connectionString = databaseUrl(database);
      const environment = Object.fromEntries(Object.entries(process.env).filter(
        ([key]) => !key.startsWith('PG') && key !== 'SHADOW_DATABASE_URL' && key !== 'DATABASE_URL',
      ));
      environment.DATABASE_URL = connectionString;
      Object.freeze(environment);
      // Linux clients run in the inspected container with a pinned socket, port and database.
      // The test role can authenticate over this isolated container's local socket.
      function containerSql(program: 'psql' | 'pg_dump', args: string[], input?: string) {
        return run('docker', ['exec', '-i', id, 'env', '-i', 'PATH=/usr/local/bin:/usr/bin:/bin',
          program, '-w', '-h', socketPath, '-p', String(serverPort), '-U', decodeURIComponent(url.username),
          '-d', database, ...args], `Fixture ${program}`, { input });
      }

      const fixture = {
        sql,
        connectionString,
        environment,
        restore(input: string) {
          containerSql('psql', ['-X', '-q', '-1', '-v', 'ON_ERROR_STOP=1'], input);
        },
        dump(mode: 'data-and-schema' | 'schema' | 'business-schema') {
          const flags = mode === 'data-and-schema' ? [] : ['--schema-only'];
          if (mode === 'business-schema') flags.push('--exclude-table=public._prisma_migrations');
          return containerSql('pg_dump', ['--no-owner', '--no-privileges', ...flags]);
        },
        prisma(action: 'deploy' | 'baseline') {
          const args = action === 'baseline' ? ['resolve', '--applied', initialMigration] : ['deploy'];
          return run(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', ...args],
            `Fixture Prisma migrate ${args[0]}`, { env: environment });
        },
      };
      if (setup === 'migrated') fixture.prisma('deploy');
      return fixture;
    },

    async dispose() {
      if (created.size === 0) return;
      await Promise.all([...created.values()].map(({ sql }) => sql?.end()));
      const provisioning = await connect(provisioner);
      try {
        for (const [database, { oid }] of created) {
          const record = await databaseRecord(provisioning, database);
          if (record?.oid !== oid || !record.owned) {
            throw new Error(`Refusing cleanup of ${database}: fixture OID or owner changed`);
          }
          // Only a successful CREATE in this run can add an entry. A plain DROP fails if still in use.
          await provisioning.query(`DROP DATABASE "${database}"`);
          created.delete(database);
          console.info(`M2 database removed: ${database} (OID ${oid}, run ${runId})`);
        }
      } finally {
        await provisioning.end();
      }
    },
  };
}
