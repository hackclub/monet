#!/usr/bin/env bash
# Starts a built image against an empty database and checks that it behaves.
# Usage: scripts/smoke.sh <image>. Removes everything it starts.
set -euo pipefail
image=${1:?usage: scripts/smoke.sh <image>}
id="monet-smoke-$$"

cleanup() {
  docker rm -fv "$id-app" "$id-db" >/dev/null 2>&1 || true
  docker network rm "$id" >/dev/null 2>&1 || true
}
trap cleanup EXIT
fail() {
  echo "FAIL: $1"
  docker logs "$id-app" 2>&1 | tail -20 || true
  exit 1
}

settings=(
  -e "DATABASE_URL=postgresql://postgres:smoke@$id-db:5432/postgres"
  -e BETTER_AUTH_URL=http://localhost:3000
  -e BETTER_AUTH_SECRET=smoke-test-only-smoke-test-only-0000
  -e HACKCLUB_CLIENT_ID=smoke -e HACKCLUB_CLIENT_SECRET=smoke
  -e DRY_RUN=true -e LIVE_HCB=false -e LIVE_SLACK=false -e LIVE_SEATS=false
)

docker network create "$id" >/dev/null
docker run -d --name "$id-db" --network "$id" -e POSTGRES_PASSWORD=smoke postgres:18-alpine >/dev/null
for _ in $(seq 30); do
  docker exec "$id-db" pg_isready -q -h 127.0.0.1 -U postgres && break
  sleep 1
done

docker run -d --name "$id-app" --network "$id" --memory 512m -p 127.0.0.1::3000 "${settings[@]}" "$image" >/dev/null
url="http://$(docker port "$id-app" 3000/tcp | head -1)"
status() { curl -s -o /dev/null -m 5 -w '%{http_code}' "$url$1" || true; }

for _ in $(seq 30); do
  [ "$(status /api/health)" = 200 ] && break
  sleep 1
done
[ "$(status /api/health)" = 200 ] || fail "never became healthy on an empty database"
echo "ok: starts on an empty database"

[ "$(docker exec "$id-app" id -u)" != 0 ] || fail "runs as root"
echo "ok: does not run as root"

[ "$(status /sign-in)" = 200 ] || fail "the sign-in page did not load"
[ "$(status /)" = 307 ] || fail "the overview opened without signing in"
css=$(curl -s "$url/sign-in" | grep -oE '/_next/static/[^"]+\.css' | head -1)
[ "$(status "$css")" = 200 ] || fail "styles are missing from the image"
echo "ok: pages and styles load, and the overview needs sign-in"

[ "$(curl -s -o /dev/null -X POST -w '%{http_code}' "$url/api/mcp")" = 401 ] || fail "the MCP server answered without a token"
[ "$(status /.well-known/oauth-protected-resource/api/mcp)" = 200 ] || fail "apps cannot find out how to sign in"
echo "ok: the MCP server needs a token, and says how to get one"

docker exec "$id-app" bun run db:migrate >/dev/null || fail "the migrate command did not run"
echo "ok: the migrate command runs twice safely"

for _ in 1 2; do
  docker exec "$id-app" bun run billing:daily | grep -q '"dryRun":true' || fail "the daily billing did not run"
done
if docker exec "$id-app" bun run billing:daily --date 2027-01-12 >/dev/null 2>&1; then
  fail "the daily billing took a made-up date outside development"
fi
docker exec "$id-app" bun run hcb:sync | grep -q '"job":"hcb:sync"' || fail "the hourly sync did not run"
echo "ok: the daily billing and hourly sync run, and only on the real date"

if docker run --rm --network "$id" "${settings[@]}" -e LIVE_HCB=true "$image" >/dev/null 2>&1; then
  fail "started with a live flag on"
fi
if docker run --rm --network "$id" "${settings[@]}" -e DRY_RUN=false "$image" >/dev/null 2>&1; then
  fail "started with DRY_RUN off"
fi
echo "ok: refuses to start with a live flag on or DRY_RUN off"

docker stop -t 2 "$id-db" >/dev/null
[ "$(status /api/health)" = 503 ] || fail "still says healthy without its database"
echo "ok: reports unhealthy when the database is gone"
