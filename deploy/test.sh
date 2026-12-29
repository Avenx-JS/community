#!/bin/sh
# Tests the deployment on this machine: deploys to a project of its own, uploads
# a file, backs up, loses the data, and restores it. Needs Docker, curl and the
# ports below. Removes everything it created, except the images.
set -eu
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME=community-deploy-test
export COMPOSE_PATH_SEPARATOR=:
export COMPOSE_FILE=docker-compose.yml:docker-compose.prod.yml
export HTTP_PORT="${HTTP_PORT:-18080}" HTTPS_PORT="${HTTPS_PORT:-18443}"
# Caddy signs a certificate for localhost itself.
export SITE_DOMAIN=localhost ACME_EMAIL=test@example.com
export MYSQL_DATABASE=community MYSQL_USER=community_api
export MYSQL_PASSWORD=test-api MYSQL_ROOT_PASSWORD=test-root RATE_LIMIT_HASH_SECRET=test-secret

mkdir -p backups
work=$(mktemp -d backups/test.XXXXXX)
export API_ENV_FILE="$work/api.env" BACKUP_ENV_FILE="$work/backup.env"
printf '%s\n' EMAIL_TRANSPORT=smtp SMTP_HOST=127.0.0.1 SMTP_FROM=test@example.com \
  HEALTH_SHUTDOWN_DELAY_MS=100 > "$API_ENV_FILE"
# A repository in the cache volume stands in for the bucket.
printf '%s\n' RESTIC_REPOSITORY=/cache/test-repository RESTIC_PASSWORD=test \
  'BACKUP_PING_URL=http://proxy/api/health?backup-done' \
  'RESTORE_TEST_PING_URL=http://proxy/api/health?restore-test-done' > "$BACKUP_ENV_FILE"

finish() {
  status=$?
  [ "$status" = 0 ] || docker compose logs --tail 40 || true
  docker compose --profile tools down --volumes --timeout 1 >/dev/null 2>&1 || true
  [ ! -f "$work/Caddyfile" ] || cat "$work/Caddyfile" > deploy/caddy/Caddyfile
  rm -rf "$work"
  [ "$status" = 0 ] && echo 'Deployment test passed.' || echo 'Deployment test FAILED.' >&2
}
trap finish EXIT

site=https://localhost:$HTTPS_PORT
fail() { echo "FAILED: $*" >&2; exit 1; }
get() { curl -ksS --max-time 20 "$@"; }
status() { get -o /dev/null -w '%{http_code}' "$@"; }
sql() {
  docker compose exec -T -e MYSQL_PWD="$2" db mysql -N -B -u"$1" community -e "$3" | tr -d '\r'
}

snapshots() { docker compose run --rm -T backup snapshots --json | grep -o '"short_id"' | wc -l; }
# Caddy accepts connections shortly before it can answer them.
await_site() { get --retry 20 --retry-delay 1 --retry-all-errors -o /dev/null "$site/api/health"; }

docker compose run --rm -T backup init
sh deploy/deploy.sh
await_site

echo '--- the platform'
[ "$(status "$site/api/health/ready")" = 200 ] || fail 'the API is not ready'
[ "$(status "$site/")" = 200 ] || fail 'the home page is not rendered'
[ "$(status "http://localhost:$HTTP_PORT/")" = 308 ] || fail 'HTTP is not redirected'
[ "$(status -6 "$site/api/health")" = 200 ] || fail 'IPv6 does not work'
for path in / /api/health; do
  [ "$(get -D - -o /dev/null "$site$path" | grep -ci '^strict-transport-security:')" = 1 ] ||
    fail "$path must have one Strict-Transport-Security header"
done
sql "$MYSQL_USER" "$MYSQL_PASSWORD" 'CREATE TABLE forbidden (id INT)' 2>/dev/null
[ -z "$(sql root "$MYSQL_ROOT_PASSWORD" "SHOW TABLES LIKE 'forbidden'")" ] ||
  fail 'the API user can change the schema'

[ "$(get -D - -o /dev/null -H 'accept-encoding: gzip' "$site/" | grep -ci '^content-encoding: gzip')" = 1 ] ||
  fail 'pages are not compressed'
[ "$(get -D - -o /dev/null -H 'accept-encoding: gzip' "$site/api/posts" | grep -ci '^content-encoding:')" = 0 ] ||
  fail 'the API must not be compressed'

echo '--- an account with an uploaded file'
token=$(get "$site/api/auth/register" -H 'content-type: application/json' \
  -d '{"username":"deploy_test","email":"deploy@example.com","password":"a long test password"}' |
  sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p')
[ -n "$token" ] || fail 'registration'
# The address the API saw is the visitor's, not the one the visitor claims.
seen=$(sql root "$MYSQL_ROOT_PASSWORD" 'SELECT ip_prefix FROM auth_sessions')
get -o /dev/null "$site/api/auth/login" -H 'content-type: application/json' -H 'x-forwarded-for: 203.0.113.7' \
  -d '{"identifier":"deploy_test","password":"a long test password"}'
[ "$(sql root "$MYSQL_ROOT_PASSWORD" 'SELECT DISTINCT ip_prefix FROM auth_sessions')" = "$seen" ] ||
  fail 'a forged X-Forwarded-For was believed'
echo 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' |
  base64 -d > "$work/avatar.png"
[ "$(status -X PUT "$site/api/users/me/avatar" -H "authorization: Bearer $token" \
  -F "file=@$work/avatar.png")" = 200 ] || fail 'upload'
avatar=$site/api/media/$(sql root "$MYSQL_ROOT_PASSWORD" 'SELECT id FROM media')/file
[ "$(status "$avatar")" = 200 ] || fail 'the uploaded file is not served'

echo '--- backup, loss, restore'
sh deploy/backup.sh
sh deploy/restore-test.sh
for done in backup-done restore-test-done; do
  docker compose logs proxy | grep -q "health?$done" || fail "$done was not reported"
done
sql root "$MYSQL_ROOT_PASSWORD" "DELETE FROM users"
docker compose run --rm -T --entrypoint sh backup -c 'rm -rf /data/media/*'
[ "$(status "$avatar")" = 404 ] || fail 'the data is still there'
before=$(snapshots)
sh deploy/restore.sh latest
[ "$(snapshots)" = $((before + 1)) ] || fail 'the state before the restore was not backed up'
await_site
[ "$(sql root "$MYSQL_ROOT_PASSWORD" 'SELECT username FROM users')" = deploy_test ] || fail 'the account is not restored'
[ "$(status "$avatar")" = 200 ] || fail 'the file is not restored'
[ "$(status -X PUT "$site/api/users/me/avatar" -H "authorization: Bearer $token" \
  -F "file=@$work/avatar.png")" = 200 ] || fail 'upload after the restore'

echo '--- a second deployment on the same day'
before=$(snapshots)
# As after "git pull": another file in the place of the mounted one.
cp deploy/caddy/Caddyfile "$work/Caddyfile"
sed 's/max-age=31536000/max-age=31536001/' "$work/Caddyfile" > "$work/changed"
mv "$work/changed" deploy/caddy/Caddyfile
sh deploy/deploy.sh
await_site
[ "$(snapshots)" = $((before + 1)) ] || fail 'the deployment removed a backup of today'
get -D - -o /dev/null "$site/" | grep -q 'max-age=31536001' || fail 'the new Caddyfile is not used'
# The last upload has replaced the first file.
avatar=$site/api/media/$(sql root "$MYSQL_ROOT_PASSWORD" 'SELECT id FROM media WHERE released_at IS NULL')/file
[ "$(status "$avatar")" = 200 ] || fail 'the data is gone after the second deployment'

echo '--- a deployment while MySQL is stopped'
docker compose stop db
if sh deploy/deploy.sh; then fail 'it was deployed without a backup'; fi
