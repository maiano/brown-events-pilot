# BrownEvents

> **Тестовое задание:** правила, маршрут тасок и сайд-квесты — в репозитории
> [rolling-scopes-school/ai-native](https://github.com/rolling-scopes-school/ai-native/tree/main/test-task).

BrownEvents serves the React/Vite frontend through nginx and runs the API on NestJS with Prisma and PostgreSQL 14. The API uses the Node release in `backend-nest/.node-version`. The legacy ASP.NET Core 6 and EF Core 6 implementation is kept as a read-only reference in `backend/`.

## Start the local demo

Use Docker Compose v2 from the repository root. Check that host ports 5000 and 5173 are free and choose an unused project name for your first run.

```sh
docker compose -p brownevents-nest-demo config --quiet
docker compose -p brownevents-nest-demo up --build -d --wait --wait-timeout 120
docker compose -p brownevents-nest-demo ps -a
docker compose -p brownevents-nest-demo logs --tail=100 postgres prepare backend
curl -fsS http://localhost:5000/health
curl -fsS http://localhost:5000/api/conferences
curl -fsSL http://localhost:5000/swagger -o /dev/null
curl -fsS http://localhost:5000/swagger/v1/swagger.json -o /dev/null
```

| Service | URL |
| --- | --- |
| React | http://localhost:5173 |
| API | http://localhost:5000/api/conferences |
| Health | http://localhost:5000/health |
| Swagger UI | http://localhost:5000/swagger |
| OpenAPI JSON | http://localhost:5000/swagger/v1/swagger.json |

Compose creates `brownevents-nest-demo_nest_demo_data`. The prior default volume is `brown-events-pilot_postgres_data`. Leave it in place and reserve it for its original deployment. The demo database is private to the Compose network and has fixed local-only connection settings.

When PostgreSQL accepts TCP connections, `prepare` runs `npm run db:deploy` followed by `npm run seed:demo`. After `prepare` exits with code 0, the API verifies the six application tables, their columns, primary and unique keys, foreign keys, and identity sequences through its own Prisma connection before listening. nginx starts after the API passes its HTTP health check. Expect PostgreSQL and the API to show `healthy`, `prepare` to show `Exited (0)`, and `GET /health` to return `{"status":"ok"}`. On an empty database the approved seed creates 3 conferences, 7 sessions, 3 speakers and 4 rooms, with no attendees or registrations.

The Dockerfile uses the lockfile for the full build install, generates Prisma Client and compiles the API and seed. The `prepare` target includes the CLI, Prisma config, migrations and compiled seed. The `runtime` target runs the compiled API as the `node` user with production dependencies, including the PostgreSQL adapter and Swagger UI distribution.

### Environment

| Setting | Usage |
| --- | --- |
| `DATABASE_URL` | Required for the API, migration and seed outside the demo stack. Provide a PostgreSQL URL for the intended database. Compose supplies its own internal demo URL. |
| `PORT` | API port outside Compose, defaults to 5000. Compose sets it to 80 to match the nginx destination `backend:80`. |
| `CHECK_DATABASE_ON_STARTUP` | Set to `true` to verify the application schema before the API listens. Compose enables it. |
| `CORS_ALLOWED_ORIGINS` | Comma-separated exact browser origins. Default `http://localhost:5173`. Include that origin explicitly if overriding the list and using the standard local React URL. |
| `BACKEND_HOST_PORT`, `FRONTEND_HOST_PORT` | Optional Compose host port overrides for isolated HTTP checks, default 5000 and 5173. |

The unchanged React bundle sends requests to `http://localhost:5000` on the browser's machine. Use the default ports for browser verification. nginx also proxies relative `/api/` requests to `backend:80`. Remote browser deployment needs a frontend follow-up to make the API base URL configurable or use the same-origin proxy. Adding a remote origin to the API's CORS allowlist alone leaves the browser's loopback URL in effect.

### Recover, repeat and clean up

Use the same Compose project name and configuration as the original deployment. Correct any reported preparation failure before retrying. Direct `docker compose restart backend` is unsupported for starting or recovering the application when preparation failed or its result is unverified. Compose can start that container without re-evaluating preparation.

```bash
bash <<'BASH'
set -Eeuo pipefail
project=brownevents-nest-demo
docker compose -p "$project" stop
docker compose -p "$project" up -d --wait --wait-timeout 120
prepare_id=$(docker compose -p "$project" ps -aq prepare)
test -n "$prepare_id"
test "$(docker inspect --type container -f '{{.State.Status}}/{{.State.ExitCode}}' "$prepare_id")" = exited/0
curl -fsS http://localhost:5000/health
curl -fsS http://localhost:5000/api/conferences
BASH
```

The recovery sequence stops the old API, runs preparation again, and checks the first conference request after startup. If migration or seed fails, `up` fails and the API stays stopped. Inspect `docker compose -p brownevents-nest-demo logs prepare backend` before retrying. Use the configured backend host port in the two curl commands if you overrode it.

On the same demo volume, the migration ledger makes repeated deployment a no-op for applied migrations. The seed checks all six business tables in one locked transaction and skips an occupied database. Recovery preserves existing rows, IDs, relationships, and sequence state. To remove the demo containers and network while keeping the database volume, use `docker compose -p brownevents-nest-demo down`. Volume deletion requires separate approval and an exact project volume name.

## Populated deployment adoption and recovery

Use the [M2 adoption rehearsal and rollback procedure](docs/specs/EXT-150/evidence/m2-schema-and-seed.md#recovery-and-rollback-procedure) for an existing database. Identify and inventory the target read-only. Back it up and rehearse on a separate restored PostgreSQL 14 clone. Compare catalogs, identities, relationships, sequence state, collation and timestamps. Hold rollout on drift, duplicates, unsafe allocation or unresolved historical sentinel handling. After operator approval, quiesce writes, apply the reviewed changes, verify the deployed catalog before recording the migration baseline, and verify data and Prisma access before switching traffic. Deploy the API runtime with the approved connection and origins. Omit demo seeding and the demo Compose preparation service from that rollout. Keep the source and backup available and reconcile post-cutover writes before any fallback.

The approved pre-cutover checkpoint is `acf226da1323baf58ee822fe9eb48527c5fc2664`. For an isolated recovery rehearsal, check it out in a separate worktree using `git worktree add --detach ../brownevents-m6 acf226da1323baf58ee822fe9eb48527c5fc2664`. Use the opt-in procedure below to avoid attaching any existing legacy volume. Handle database recovery under the M2 gate before routing deployment traffic.

## Run the legacy reference on an isolated database

Run from the repository root. Choose a fresh prefix and a free HTTP port. These commands attach a dedicated empty volume to a private Docker network. The legacy app initializes and seeds only that scratch database.

```sh
set -e
legacy="brownevents-legacy-$(uuidgen | tr '[:upper:]' '[:lower:]')"
docker network create "$legacy"
docker volume create "${legacy}-pg"
docker run -d --name "${legacy}-db" --network "$legacy" --network-alias pg \
  --mount "type=volume,source=${legacy}-pg,target=/var/lib/postgresql/data" \
  -e POSTGRES_DB=legacy_reference -e POSTGRES_USER=legacy -e POSTGRES_PASSWORD=legacy_demo_only \
  --health-cmd 'pg_isready -h 127.0.0.1 -U legacy -d legacy_reference' \
  --health-interval 2s --health-timeout 5s --health-retries 15 postgres:14
for attempt in $(seq 1 30); do
  if [ "$(docker inspect -f '{{.State.Health.Status}}' "${legacy}-db")" = healthy ]; then break; fi
  sleep 1
done
test "$(docker inspect -f '{{.State.Health.Status}}' "${legacy}-db")" = healthy
docker build -t brownevents-legacy-reference -f backend/BrownEvents.Api/Dockerfile backend
docker run -d --name "${legacy}-api" --network "$legacy" -p 127.0.0.1:15000:80 \
  -e ASPNETCORE_ENVIRONMENT=Production \
  -e 'ConnectionStrings__DefaultConnection=Host=pg;Port=5432;Database=legacy_reference;Username=legacy;Password=legacy_demo_only' \
  brownevents-legacy-reference
curl -fsS --retry 10 --retry-all-errors --retry-max-time 60 http://localhost:15000/api/conferences
```

Use each API with its own database. To retire this scratch setup, run `docker stop "${legacy}-api" "${legacy}-db"`, `docker rm "${legacy}-api" "${legacy}-db"` and `docker network rm "$legacy"`. The scratch volume remains available.

## Local checks

Run `npm ci && npm run prisma:generate && npm run build && npm run test:unit` in `backend-nest/`. Run `npm ci && npm run build` in `frontend/`. For the full backend CI equivalent, keep loopback port 55433 free and run `bash backend-nest/scripts/local-ci.sh` from the repository root. The script checks the disposable database before migration and removes its container by ID on exit. See the [M7 deployment evidence](docs/specs/EXT-150/evidence/m7-deployment.md) for the isolated CI database, deployment tests and browser reproduction.
