import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, join } from 'node:path';
import { expect, it } from 'vitest';

const owned = 'a'.repeat(64);
const volume = 'b'.repeat(64);

// Run the real Bash entrypoint with controlled command failures. The live CI-equivalent
// run exercises the same successful path with Docker, PostgreSQL and Prisma.
const commandStub = String.raw`
const fs = require('node:fs');
const command = require('node:path').basename(process.argv[1]);
const args = process.argv.slice(2);
const scenario = process.env.RUNBOOK_CASE;
const [action] = args;
const owned = 'a'.repeat(64);
fs.appendFileSync(process.env.RUNBOOK_LOG, JSON.stringify([command, ...args]) + '\n');

if (command === 'node') {
  if (process.env.CI_POSTGRES_CONTAINER_ID !== owned ||
      new URL(process.env.DATABASE_URL).host !== '127.0.0.1:55433') process.exit(91);
  process.exit(scenario === 'guard' ? 24 : 0);
}
if (command === 'npm') process.exit(0);

if (action === 'create') {
  if (scenario === 'create') process.exit(21);
  if (scenario === 'collision') process.exit(125);
  console.log(owned);
  process.exit(0);
}
if (!args.includes(owned)) process.exit(92);
if (action === 'start') process.exit(scenario === 'start' ? 22 : 0);
if (action === 'port') console.log('127.0.0.1:55433');
if (action === 'inspect') {
  const format = args[args.indexOf('-f') + 1];
  if (format === '{{.Id}}') console.log(owned);
  else if (format === '{{.State.Health.Status}}') console.log(scenario === 'health' ? 'unhealthy' : 'healthy');
  else if (format.includes('/var/lib/postgresql/data')) console.log('b'.repeat(64));
  else process.exit(93);
}
if (action === 'container' && args.join(' ') !== 'container rm -f ' + owned) process.exit(94);
`;

it.each([
  ['create', 21, false],
  ['collision', 125, false],
  ['start', 22, true],
  ['health', 1, true],
  ['guard', 24, true],
  ['success', 0, true],
] as const)('local CI runbook enforces ownership and fail-closed migration for %s', (scenario, status, ownsContainer) => {
  const scratch = mkdtempSync(join(tmpdir(), 'ext150-m7-runbook-'));
  try {
    const stub = join(scratch, 'command');
    const log = join(scratch, 'commands.jsonl');
    writeFileSync(stub, `#!${process.execPath}\n${commandStub}`, { mode: 0o700 });
    for (const name of ['docker', 'node', 'npm']) symlinkSync(basename(stub), join(scratch, name));
    const result = spawnSync('bash', ['scripts/local-ci.sh'], {
      encoding: 'utf8', timeout: 30_000,
      env: { ...process.env, PATH: `${scratch}${delimiter}${process.env.PATH}`, RUNBOOK_CASE: scenario, RUNBOOK_LOG: log },
    });
    expect(result.status, result.stderr).toBe(status);
    const calls: string[][] = readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    const docker = calls.filter(([command]) => command === 'docker');
    expect(docker[0].slice(0, 4)).toEqual(['docker', 'create', '--name', 'ext150-m7-ci-review']);
    expect(docker[0]).not.toContain(volume);
    expect(docker.slice(1).every((args) => args.at(-1) === owned || args.at(-2) === owned)).toBe(true);
    const cleanup = ['docker', 'container', 'rm', '-f', owned];
    if (ownsContainer) expect(docker.at(-1)).toEqual(cleanup);
    else expect(docker).toHaveLength(1);

    const migrations = calls.filter((args) => args.join(' ') === 'npm run db:deploy');
    expect(migrations).toHaveLength(scenario === 'success' ? 1 : 0);
    if (scenario === 'success') {
      const guard = calls.findIndex(([command]) => command === 'node');
      expect(guard).toBeGreaterThan(calls.findIndex((args) => args[1] === 'port'));
      expect(calls.indexOf(migrations[0])).toBe(guard + 1);
      expect(calls.at(-1)).toEqual(cleanup);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
