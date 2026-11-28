#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
owned_id=
cleanup() {
  local status=$?
  trap - EXIT
  if [[ "$owned_id" =~ ^[0-9a-f]{64}$ ]]; then
    if ! docker container rm -f "$owned_id" >/dev/null; then
      printf 'Could not remove the owned CI container %s\n' "$owned_id" >&2
      if (( status == 0 )); then status=1; fi
    fi
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Capture only a successful create. A start failure still leaves an exact ID for cleanup.
created_id=$(docker create --name ext150-m7-ci-review \
  --label brownevents.test-purpose=ext150-ci-postgres \
  -e POSTGRES_DB=ext150_m7_ci -e POSTGRES_USER=brown_ci -e POSTGRES_PASSWORD=ci_only \
  -p 127.0.0.1:55433:5432 --health-cmd 'pg_isready -h 127.0.0.1 -U brown_ci -d ext150_m7_ci' \
  --health-interval 2s --health-timeout 5s --health-retries 15 postgres:14.24)
[[ "$created_id" =~ ^[0-9a-f]{64}$ ]]
owned_id=$created_id
[[ "$(docker inspect --type container -f '{{.Id}}' "$owned_id")" == "$owned_id" ]]
mount_format='{{if eq (len .Mounts) 1}}{{range .Mounts}}{{if and (eq .Type "volume") (eq .Destination "/var/lib/postgresql/data")}}{{.Name}}{{end}}{{end}}{{end}}'
volume=$(docker inspect --type container -f "$mount_format" "$owned_id")
# PostgreSQL's image declares a data volume. With no mount overrides Docker allocates it at create.
[[ "$volume" =~ ^[0-9a-f]{64}$ ]]
docker start "$owned_id" >/dev/null

for (( attempt=0; attempt<45; attempt++ )); do
  health=$(docker inspect --type container -f '{{.State.Health.Status}}' "$owned_id")
  case "$health" in
    healthy) break ;;
    starting) sleep 2 ;;
    *) printf 'Disposable CI PostgreSQL failed its health check.\n' >&2; exit 1 ;;
  esac
done
[[ "$health" == healthy ]]
[[ "$(docker port "$owned_id" 5432/tcp)" == 127.0.0.1:55433 ]]
[[ "$(docker inspect --type container -f "$mount_format" "$owned_id")" == "$volume" ]]

export npm_config_update_notifier=false
export CI_POSTGRES_CONTAINER_ID="$owned_id"
export DATABASE_URL=postgresql://brown_ci:ci_only@127.0.0.1:55433/ext150_m7_ci
npm ci
npm run prisma:generate
npm run build
npm run test:unit
# The shared guard compares the captured container's socket identity with this exact TCP URL.
node --input-type=module -e 'import { prepareTestRun } from "./dist-test/test/support/test-database.js"; await prepareTestRun()'
npm run db:deploy
npm run test:integration -- --no-file-parallelism
