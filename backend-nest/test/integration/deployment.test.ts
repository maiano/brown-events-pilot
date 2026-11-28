import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { demoSnapshotSql } from '../support/demo-snapshot.js';
import { initialMigration } from '../support/test-database.js';

const root = resolve('..');
const localOrigin = 'http://localhost:5173';
const deniedOrigin = 'https://unrelated.example';
const expectedSeed = JSON.parse(readFileSync('test/fixtures/legacy-demo-expected.json', 'utf8'));

function docker(args: string[], timeout = 120_000) {
  return execFileSync('docker', args, {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout,
  }).trim();
}

function newProject(purpose: string, override: string) {
  const project = `ext150-m7-${purpose}-${randomUUID().slice(0, 12)}`;
  const volume = `${project}_nest_demo_data`;
  const network = `${project}_default`;
  const args = ['compose', '--env-file', '/dev/null', '-p', project, '-f', 'docker-compose.yml'];
  args.push('-f', override);
  const compose = (...commands: string[]) => docker([...args, ...commands], 720_000);
  const config = JSON.parse(compose('config', '--format', 'json'));

  // Refuse any effective database target other than this test's own new Compose volume and DNS.
  expect(config.volumes).toEqual({ nest_demo_data: { name: volume } });
  expect(Object.keys(config.networks)).toEqual(['default']);
  expect(config.networks.default.name).toBe(network);
  expect(config.networks.default.external).not.toBe(true);
  expect(config.services.postgres.volumes).toEqual([
    expect.objectContaining({ type: 'volume', source: 'nest_demo_data', target: '/var/lib/postgresql/data' }),
  ]);
  expect(config.services.postgres.ports).toBeUndefined();
  for (const name of ['prepare', 'backend']) {
    const url = new URL(config.services[name].environment.DATABASE_URL);
    expect(url.host).toBe('postgres:5432');
    expect(url.pathname).toBe('/brownevents_demo');
    expect(config.services[name].networks).toEqual({ default: null });
  }
  expect(docker(['volume', 'ls', '-q', '--filter', `name=^${volume}$`])).toBe('');
  expect(docker(['network', 'ls', '-q', '--filter', `name=^${network}$`])).toBe('');
  expect(compose('ps', '-aq')).toBe('');

  const tags = ['backend', 'prepare', 'frontend'].map((service) => `${project}-${service}:latest`);
  const matchingImages = (tag: string) => docker(['image', 'ls', '-q', '--filter', `reference=${tag}`]);
  const imageField = (image: string, format: string) => docker(['image', 'inspect', '-f', format, image]);
  const taggedImages = new Map<string, string>();
  for (const tag of tags) expect(matchingImages(tag)).toBe('');

  function tagImage(service: string, image: string) {
    const tag = `${project}-${service}:latest`;
    expect(tags).toContain(tag);
    expect(matchingImages(tag)).toBe('');
    taggedImages.set(tag, imageField(image, '{{.Id}}'));
    docker(['tag', image, tag]);
  }

  const id = (service: string) => compose('ps', '-aq', service);
  const inspect = (service: string, format: string) =>
    docker(['inspect', '--format', format, id(service)]);
  const sql = (statement: string, database = 'brownevents_demo') => compose('exec', '-T', 'postgres', 'psql', '-XAt',
    '-v', 'ON_ERROR_STOP=1', '-U', 'brown_demo', '-d', database, '-c', statement);
  const snapshot = (database?: string) =>
    JSON.parse(sql(`SELECT row_to_json(snapshot) FROM (${demoSnapshotSql}) snapshot`, database));
  const sequences = (database?: string) => {
    const queries = Object.keys(expectedSeed).map((table) =>
      `SELECT '${table}', last_value, is_called FROM public."${table}_Id_seq"`);
    return sql(`${queries.join(' UNION ALL ')} ORDER BY 1`, database);
  };
  const endpoint = (service: string) => {
    const port = compose('port', service, '80').split(':').at(-1);
    if (!port || !/^\d+$/.test(port)) throw new Error(`Missing published port for ${service}`);
    return `http://127.0.0.1:${port}`;
  };

  function cleanup() {
    const failures: unknown[] = [];
    let volumeBefore: string | undefined;
    const findVolume = () => docker(['volume', 'ls', '-q', '--filter', `name=^${volume}$`]);
    // Prove tag ownership even if setup stopped during a build, before images had been inspected.
    for (const action of [
      () => { volumeBefore = findVolume(); },
      () => compose('down'),
      ...tags.map((tag) => () => {
        if (!matchingImages(tag)) return;
        const tagged = taggedImages.get(tag);
        if (tagged) expect(imageField(tag, '{{.Id}}')).toBe(tagged);
        else expect(imageField(tag, '{{index .Config.Labels "com.docker.compose.project"}}')).toBe(project);
        docker(['image', 'rm', tag]);
      }),
      () => {
        expect(compose('ps', '-aq')).toBe('');
        expect(docker(['network', 'ls', '-q', '--filter', `name=^${network}$`])).toBe('');
        for (const tag of tags) expect(matchingImages(tag)).toBe('');
        const volumeAfter = findVolume();
        expect(volumeAfter).toBe(volumeBefore);
        if (volumeAfter) expect(docker(['volume', 'inspect', '-f', '{{index .Labels "com.docker.compose.project"}}', volume])).toBe(project);
      },
    ]) {
      try { action(); } catch (error) { failures.push(error); }
    }
    if (failures.length) throw new AggregateError(failures, `Could not clean up ${project}`);
  }

  return { compose, config, id, inspect, sql, snapshot, sequences, endpoint, volume, network, project, tagImage, cleanup };
}

type Project = ReturnType<typeof newProject>;

async function firstBusinessRequest(api: string, ids: number[]) {
  const health = await fetch(`${api}/health`, { signal: AbortSignal.timeout(10_000) });
  expect(health.status).toBe(200);
  expect(await health.json()).toEqual({ status: 'ok' });
  const business = await fetch(`${api}/api/conferences`, { signal: AbortSignal.timeout(10_000) });
  expect(business.status).toBe(200);
  expect((await business.json()).map(({ id }: { id: number }) => id)).toEqual(ids);
}

// Keep this sequence aligned with the README supported stop-and-up procedure.
function recover(project: Project, ...services: string[]) {
  project.compose('stop');
  project.compose('up', '-d', '--no-build', '--wait', '--wait-timeout', '120', ...services);
}

describe.runIf(process.env.DEPLOYMENT_TEST === '1')('M7 deployment', () => {
  const projects: ReturnType<typeof newProject>[] = [];
  const runtimeContainers = new Set<string>();
  let demo: Project;
  let schema: Project;
  let override: string;
  let scratch: string;

  function project(purpose: string, config = override) {
    const fixture = newProject(purpose, config);
    projects.push(fixture);
    return fixture;
  }

  function reuseImages(fixture: Project, ...services: string[]) {
    for (const service of services) {
      fixture.tagImage(service, demo.inspect(service, '{{.Image}}'));
    }
  }

  function removeRuntime(id: string) {
    docker(['container', 'rm', '-f', id]);
    runtimeContainers.delete(id);
  }

  function startRuntime(database: string, unreachable = false) {
    const target = unreachable ? '127.0.0.1:1' : 'postgres:5432';
    const id = docker(['create', '--network', schema.network,
      '-e', 'CHECK_DATABASE_ON_STARTUP=true',
      '-e', `DATABASE_URL=postgresql://brown_demo:local_demo_only@${target}/${database}`,
      demo.inspect('backend', '{{.Image}}')]);
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    runtimeContainers.add(id);
    docker(['start', id]);
    return id;
  }

  function assertRuntimeReady(id: string, ids: number[]) {
    // These standalone runtime probes need only their own network namespace.
    // The Compose tests separately cover published ports and nginx.
    const result = docker(['exec', id, 'node', '--input-type=module', '-e', `
      import { setTimeout as delay } from 'node:timers/promises';
      const api = 'http://127.0.0.1:80';
      let ready;
      for (let attempt = 0; attempt < 30; attempt++) {
        try {
          const health = await fetch(api + '/health', { signal: AbortSignal.timeout(500) });
          if (health.ok && (await health.json()).status === 'ok') { ready = true; break; }
        } catch { /* The listener is still starting. */ }
        await delay(200);
      }
      if (!ready) throw new Error('Runtime did not become ready');
      const response = await fetch(api + '/api/conferences', { signal: AbortSignal.timeout(10_000) });
      console.log(JSON.stringify({ status: response.status, ids: (await response.json()).map(({ id }) => id) }));
    `], 45_000);
    expect(JSON.parse(result)).toEqual({ status: 200, ids });
  }

  function runtimeMustFail(id: string, reason: string) {
    expect(docker(['wait', id], 30_000)).toBe('1');
    const logs = spawnSync('docker', ['logs', id], { cwd: root, encoding: 'utf8', timeout: 30_000 });
    expect(logs.status).toBe(0);
    expect(logs.stdout + logs.stderr).not.toContain('Nest application successfully started');
    expect(logs.stderr.trim()).toBe(`Database startup verification failed: ${reason}`);
    expect(docker(['inspect', '-f', '{{.State.Status}}/{{.State.ExitCode}}', id])).toBe('exited/1');
  }

  beforeAll(async () => {
    scratch = mkdtempSync(resolve(tmpdir(), 'ext150-m7-deployment-'));
    override = resolve(scratch, 'ports.yml');
    writeFileSync(override, `
services:
  backend:
    ports: !override ["127.0.0.1::80"]
    environment:
      CORS_ALLOWED_ORIGINS: http://localhost:5173, https://approved.example
  frontend:
    ports: !override ["127.0.0.1::80"]
`);
    demo = project('deploy');
    demo.compose('up', '--build', '-d', '--wait', '--wait-timeout', '90');
    await firstBusinessRequest(demo.endpoint('backend'), [1, 2, 3]);
  }, 735_000);

  afterAll(() => {
    const failures: unknown[] = [];
    for (const action of [
      ...[...runtimeContainers].map((id) => () => removeRuntime(id)),
      ...[...projects].reverse().map((fixture) => () => fixture.cleanup()),
      () => {
        if (scratch) {
          rmSync(scratch, { recursive: true, force: true });
          expect(existsSync(scratch)).toBe(false);
        }
      },
    ]) {
      try { action(); } catch (error) { failures.push(error); }
    }
    if (failures.length) throw new AggregateError(failures, 'Could not clean up disposable deployment resources');
  }, 400_000);

  it('uses only the migrated images, readiness gates and isolated PostgreSQL on the application network', () => {
    const { config, inspect, sql, compose, volume } = demo;
    expect(Object.keys(config.services).sort()).toEqual(['backend', 'frontend', 'postgres', 'prepare']);
    expect(config.services.backend.build).toMatchObject({ context: resolve(root, 'backend-nest'), target: 'runtime' });
    expect(config.services.backend.environment.CHECK_DATABASE_ON_STARTUP).toBe('true');
    expect(config.services.prepare.build).toMatchObject({ context: resolve(root, 'backend-nest'), target: 'prepare' });
    expect(config.services.prepare.depends_on.postgres.condition).toBe('service_healthy');
    expect(config.services.backend.depends_on.postgres.condition).toBe('service_healthy');
    expect(config.services.backend.depends_on.prepare.condition).toBe('service_completed_successfully');
    expect(config.services.frontend.depends_on.backend.condition).toBe('service_healthy');
    expect(config.services.postgres.healthcheck.test.join(' ')).toContain('pg_isready -h 127.0.0.1');
    expect(inspect('postgres', '{{.State.Health.Status}}')).toBe('healthy');
    expect(inspect('backend', '{{.State.Health.Status}}')).toBe('healthy');
    expect(inspect('prepare', '{{.State.Status}}/{{.State.ExitCode}}')).toBe('exited/0');
    const logs = compose('logs', 'prepare');
    expect(logs).toMatch(/migration.*(?:applied|deploy)/i);
    expect(logs).toContain('Demo seed complete.');
    expect(inspect('postgres', '{{range .Mounts}}{{.Name}}{{end}}')).toBe(volume);
    expect(docker(['ps', '-aq', '--filter', `volume=${volume}`])).toBe(demo.id('postgres').slice(0, 12));
    expect(sql("SELECT current_setting('server_version_num')")).toMatch(/^14\d{4}$/);
    expect(sql('SELECT migration_name FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL'))
      .toBe(initialMigration);
  }, 60_000);

  it('starts the pinned production entrypoint and serves health, Swagger, Prisma data, and nginx routes', async () => {
    expect(demo.inspect('backend', '{{json .Config.Cmd}}')).toBe('["node","dist/main.js"]');
    expect(demo.inspect('backend', '{{.Config.User}}')).toBe('node');
    expect(demo.inspect('backend', '{{.HostConfig.Init}}')).toBe('true');
    expect(demo.inspect('backend', '{{json .Config.ExposedPorts}}')).toBe('{"80/tcp":{}}');
    expect(demo.compose('exec', '-T', 'backend', 'node', '-p', 'process.versions.node'))
      .toBe(readFileSync('.node-version', 'utf8').trim());
    expect(demo.compose('exec', '-T', 'backend', 'node', '-e',
      'console.log(require.resolve("swagger-ui-dist/swagger-ui-bundle.js"))')).toContain('swagger-ui-bundle.js');
    expect(demo.compose('exec', '-T', 'backend', 'node', '-e',
      'const fs = require("node:fs"); for (const name of ["prisma", "@prisma/config", "effect", "typescript"]) { if (fs.existsSync("node_modules/" + name)) throw new Error(name + " was packaged"); }'))
      .toBe('');
    const api = demo.endpoint('backend');
    const frontend = demo.endpoint('frontend');
    const health = await fetch(`${api}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: 'ok' });
    const ui = await fetch(`${api}/swagger`);
    expect(ui.status).toBe(200);
    expect(await ui.text()).toContain('Swagger UI');
    for (const asset of ['swagger-ui.css', 'swagger-ui-bundle.js']) {
      expect((await fetch(`${api}/swagger/${asset}`)).status).toBe(200);
    }
    const swagger = await fetch(`${api}/swagger/v1/swagger.json`);
    expect(swagger.status).toBe(200);
    const document = await swagger.json();
    expect(Object.values(document.paths).flatMap((path) => Object.keys(path as object))).toHaveLength(12);
    const conferences = await fetch(`${api}/api/conferences`);
    expect(conferences.status).toBe(200);
    const rows = await conferences.text();
    expect(JSON.parse(rows).map(({ id }: { id: number }) => id)).toEqual([1, 2, 3]);
    const proxy = await fetch(`${frontend}/api/conferences`);
    expect(proxy.status).toBe(200);
    expect(await proxy.text()).toBe(rows);
    const spa = await fetch(`${frontend}/conferences/1`);
    expect(spa.status).toBe(200);
    expect(await spa.text()).toContain('<div id="root">');
  }, 60_000);

  it('repeats prepare and startup with exact M2 rows, IDs, links and sequence state unchanged', async () => {
    expect(demo.snapshot()).toEqual(expectedSeed);
    const before = demo.sequences();
    const fingerprint = demo.sql('SELECT system_identifier FROM pg_control_system()');
    recover(demo);
    await firstBusinessRequest(demo.endpoint('backend'), [1, 2, 3]);
    expect(demo.inspect('prepare', '{{.State.Status}}/{{.State.ExitCode}}')).toBe('exited/0');
    expect(demo.compose('logs', 'prepare')).toContain('No pending migrations to apply.');
    expect(demo.compose('logs', 'prepare')).toContain('Demo seed skipped');
    expect(demo.inspect('backend', '{{.State.Health.Status}}')).toBe('healthy');
    expect(demo.sql('SELECT system_identifier FROM pg_control_system()')).toBe(fingerprint);
    expect(demo.snapshot()).toEqual(expectedSeed);
    expect(demo.sequences()).toBe(before);
    expect((await fetch(`${demo.endpoint('frontend')}/api/conferences`)).status).toBe(200);
  }, 240_000);

  it('preserves application-created registrations and sequence state through another full recovery', async () => {
    const registration = await fetch(`${demo.endpoint('backend')}/api/conferences/1/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ firstName: 'Recovery', lastName: 'Fixture', email: 'm7-recovery@example.test' }),
    });
    expect(registration.status).toBe(201);
    const before = demo.snapshot();
    expect(before.registrations).toHaveLength(1);
    expect(before.attendees).toHaveLength(1);
    const sequences = demo.sequences();
    recover(demo);
    await firstBusinessRequest(demo.endpoint('backend'), [1, 2, 3]);
    expect(demo.snapshot()).toEqual(before);
    expect(demo.sequences()).toBe(sequences);
  }, 240_000);

  it('exposes CORS only for configured origins and preserves structured registration errors', async () => {
    const endpoint = `${demo.endpoint('backend')}/api/conferences/1/register`;
    for (const origin of [localOrigin, 'https://approved.example', deniedOrigin]) {
      const allowed = origin !== deniedOrigin;
      const preflight = await fetch(endpoint, {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
      });
      expect(preflight.headers.get('access-control-allow-origin')).toBe(allowed ? origin : null);
      if (allowed) {
        expect(preflight.status).toBe(204);
        expect(preflight.headers.get('access-control-allow-methods')?.split(',')).toEqual(
          expect.arrayContaining(['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']),
        );
        expect(preflight.headers.get('access-control-allow-headers')?.toLowerCase()).toBe('content-type');
      }
      const invalid = await fetch(endpoint, {
        method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{',
      });
      expect(invalid.status).toBe(400);
      expect(invalid.headers.get('access-control-allow-origin')).toBe(allowed ? origin : null);
      expect(await invalid.json()).toMatchObject({
        statusCode: 400, code: 'VALIDATION_ERROR', errors: [expect.objectContaining({ field: 'body' })],
      });
    }
    const noOrigin = await fetch(`${demo.endpoint('backend')}/health`);
    expect(noOrigin.status).toBe(200);
    expect(noOrigin.headers.get('access-control-allow-origin')).toBeNull();
  }, 60_000);

  it.each([
    ['migration', 'DATABASE_URL=postgresql://127.0.0.1:1/fail npm run db:deploy && npm run seed:demo'],
    ['seed', 'npm run db:deploy && DATABASE_URL=postgresql://127.0.0.1:1/fail npm run seed:demo'],
  ])('gates recovery when %s fails, then recovers on the same volume', async (stage, command) => {
    const failureOverride = resolve(override, '..', `${stage}-failure.yml`);
    writeFileSync(failureOverride, readFileSync(override, 'utf8') + `
  prepare:
    command: ${JSON.stringify(['sh', '-ec', command])}
`);
    const failure = project(stage, failureOverride);
    reuseImages(failure, 'prepare', 'backend');
    expect(() => recover(failure, 'backend')).toThrow();
    expect(failure.inspect('postgres', '{{.State.Health.Status}}')).toBe('healthy');
    expect(failure.inspect('postgres', '{{range .Mounts}}{{.Name}}{{end}}')).toBe(failure.volume);
    expect(failure.inspect('prepare', '{{.State.Status}}/{{.State.ExitCode}}')).toMatch(/^exited\/[1-9]\d*$/);
    expect(failure.inspect('backend', '{{.State.Status}}')).toBe('created');
    const logs = failure.compose('logs', 'prepare');
    if (stage === 'seed') {
      expect(logs).toContain('Applying migration');
      expect(logs).toContain('seed:demo');
      expect(failure.sql('SELECT count(*) FROM public.conferences')).toBe('0');
    } else {
      expect(logs).not.toContain('seed:demo');
      expect(failure.sql("SELECT to_regclass('public._prisma_migrations') IS NULL")).toBe('t');
    }
    const identity = failure.sql('SELECT system_identifier FROM pg_control_system()');
    // Remove the injected failure, then run exactly the supported stop-and-up recovery.
    writeFileSync(failureOverride, readFileSync(override, 'utf8'));
    recover(failure, 'backend');
    expect(failure.inspect('prepare', '{{.State.Status}}/{{.State.ExitCode}}')).toBe('exited/0');
    await firstBusinessRequest(failure.endpoint('backend'), [1, 2, 3]);
    expect(failure.snapshot()).toEqual(expectedSeed);
    expect(failure.sql('SELECT system_identifier FROM pg_control_system()')).toBe(identity);
    expect(demo.inspect('backend', '{{.State.Health.Status}}')).toBe('healthy');
  }, 240_000);

  describe('production image database readiness', () => {
    const ledger = 'SELECT migration_name FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL';

    beforeAll(() => {
      schema = project('schema');
      reuseImages(schema, 'prepare', 'backend');
      schema.compose('up', '-d', '--wait', '--wait-timeout', '120', 'postgres');
      expect(schema.inspect('postgres', '{{range .Mounts}}{{.Name}}{{end}}')).toBe(schema.volume);
      expect(docker(['ps', '-aq', '--filter', `volume=${schema.volume}`])).toBe(schema.id('postgres').slice(0, 12));
      schema.compose('run', '--rm', '--no-deps', 'prepare', 'npm', 'run', 'db:deploy');
      expect(schema.sql(ledger)).toBe(initialMigration);
    }, 180_000);

    it('accepts an empty migrated database without writing rows or advancing sequences', () => {
      const before = schema.snapshot();
      expect(before).toEqual(Object.fromEntries(Object.keys(expectedSeed).map((table) => [table, []])));
      const sequences = schema.sequences();
      const id = startRuntime('brownevents_demo');
      try {
        assertRuntimeReady(id, []);
        expect(schema.snapshot()).toEqual(before);
        expect(schema.sequences()).toBe(sequences);
      } finally {
        removeRuntime(id);
      }
    }, 60_000);

    it('refuses to listen when the database is unreachable', () => {
      const id = startRuntime('unreachable', true);
      try { runtimeMustFail(id, 'could not query the database catalog'); } finally { removeRuntime(id); }
    }, 60_000);

    it.each([
      ['probe_table', 'ALTER TABLE public.rooms RENAME TO rooms_missing', 'missing required table public.rooms'],
      ['probe_title', 'ALTER TABLE public.conferences RENAME COLUMN "Title" TO "TitleDrift"', 'incompatible columns in public.conferences'],
      ['probe_column', 'ALTER TABLE public.speakers RENAME COLUMN "FirstName" TO "FirstNameDrift"', 'incompatible columns in public.speakers'],
      ['probe_type', 'ALTER TABLE public.sessions ALTER COLUMN "Capacity" TYPE bigint', 'incompatible columns in public.sessions'],
      ['probe_nullable', 'ALTER TABLE public.rooms ALTER COLUMN "Capacity" DROP NOT NULL', 'incompatible columns in public.rooms'],
      ['probe_pk', 'ALTER TABLE public.registrations DROP CONSTRAINT "PK_registrations", ADD CONSTRAINT "PK_registrations" PRIMARY KEY ("Id", "ConferenceId")', 'incompatible constraints in public.registrations'],
      ['probe_unique', 'ALTER TABLE public.registrations DROP CONSTRAINT "UQ_registrations_ConferenceId_AttendeeId"', 'incompatible constraints in public.registrations'],
      ['probe_fk', 'ALTER TABLE public.sessions DROP CONSTRAINT "FK_sessions_rooms_RoomId"', 'incompatible constraints in public.sessions'],
      ['probe_sequence', 'ALTER SEQUENCE public."rooms_Id_seq" INCREMENT BY 2', 'incompatible identity sequence in public.rooms'],
    ])('refuses incompatible catalog case %s before listening despite an applied ledger', (database, drift, reason) => {
      schema.sql(`CREATE DATABASE "${database}" TEMPLATE brownevents_demo`);
      schema.sql(drift, database);
      expect(schema.sql(ledger, database)).toBe(initialMigration);
      const id = startRuntime(database);
      try { runtimeMustFail(id, reason); } finally { removeRuntime(id); }
    }, 75_000);

    it('accepts a populated valid schema and preserves all rows, links and sequence state', () => {
      schema.compose('run', '--rm', '--no-deps', 'prepare', 'npm', 'run', 'seed:demo');
      const before = schema.snapshot();
      expect(before).toEqual(expectedSeed);
      const sequences = schema.sequences();
      const id = startRuntime('brownevents_demo');
      try {
        assertRuntimeReady(id, [1, 2, 3]);
        expect(schema.snapshot()).toEqual(before);
        expect(schema.sequences()).toBe(sequences);
      } finally {
        removeRuntime(id);
      }
    }, 90_000);

    it('blocks ordinary Compose recovery on occupied Title drift even when migration and seed succeed', () => {
      // This volume belongs to this suite. No retained volume is attached to the project.
      expect(schema.sql('SELECT count(*) FROM public.conferences')).toBe('3');
      schema.sql('ALTER TABLE public.conferences RENAME COLUMN "Title" TO "TitleDrift"');
      expect(() => recover(schema, 'backend')).toThrow();
      expect(schema.inspect('prepare', '{{.State.Status}}/{{.State.ExitCode}}')).toBe('exited/0');
      expect(schema.compose('logs', 'prepare')).toContain('No pending migrations to apply.');
      expect(schema.compose('logs', 'prepare')).toContain('Demo seed skipped');
      expect(schema.inspect('backend', '{{.State.Status}}/{{.State.ExitCode}}')).toBe('exited/1');
      expect(schema.compose('logs', 'backend')).toContain('incompatible columns in public.conferences');
      expect(schema.compose('logs', 'backend')).not.toContain('Nest application successfully started');
      expect(schema.sql('SELECT count(*) FROM public.conferences')).toBe('3');
    }, 180_000);
  });

  it('cleans partial setup after an injected interruption and retains only the owned DB volume', () => {
    const folder = mkdtempSync(resolve(scratch, 'interrupted-'));
    const partialOverride = resolve(folder, 'ports.yml');
    let partial: Project | undefined;
    try {
      expect(() => {
        writeFileSync(partialOverride, readFileSync(override, 'utf8'));
        partial = newProject('interrupted', partialOverride);
        reuseImages(partial, 'backend');
        partial.compose('create', 'postgres');
        throw new Error('injected interruption after resource creation');
      }).toThrow('injected interruption after resource creation');
    } finally {
      try { partial?.cleanup(); } finally { rmSync(folder, { recursive: true, force: true }); }
    }
    expect(existsSync(folder)).toBe(false);
    expect(docker(['volume', 'ls', '-q', '--filter', `name=^${partial!.volume}$`])).toBe(partial!.volume);
  }, 120_000);

});
