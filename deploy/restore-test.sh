#!/bin/sh
# Proves that a backup can be restored, without touching the platform: loads the
# dump into a throwaway MySQL server and checks that the backup has every media
# file the database names.
#   sh deploy/restore-test.sh [snapshot, default: latest]
set -eu
cd "$(dirname "$0")/.."
snapshot=${1:-latest}
umask 077
mkdir -p backups
dump=backups/restore-test.sql
name=community-restore-test-$$
trap 'rm -f "$dump" "$dump".*; docker rm -fv "$name" >/dev/null 2>&1 || true' EXIT
# A backup may be running.
restic() { docker compose run --rm -T backup --retry-lock 10m "$@"; }

restic check --read-data-subset=5%
restic dump "$snapshot" /data/db/community.sql > "$dump"

# The MySQL image of the platform, without a network.
docker run -d --name "$name" --network none -e MYSQL_ALLOW_EMPTY_PASSWORD=1 \
  "$(docker inspect -f '{{.Config.Image}}' "$(docker compose ps -q db)")" >/dev/null
tries=0
# Over TCP: the server that MySQL starts for its own setup only has a socket.
until docker exec "$name" mysqladmin ping -h 127.0.0.1 --silent >/dev/null 2>&1; do
  tries=$((tries + 1))
  [ "$tries" -lt 90 ] || { echo 'The test server did not start.' >&2; exit 1; }
  sleep 1
done
docker exec -i "$name" mysql < "$dump"
query() { docker exec "$name" mysql -N -B community -e "$1"; }

echo "Restored migrations: $(query 'SELECT COUNT(*) FROM schema_migrations')," \
  "users: $(query 'SELECT COUNT(*) FROM users'), posts: $(query 'SELECT COUNT(*) FROM posts')"

query 'SELECT storage_key FROM media WHERE released_at IS NULL' > "$dump.keys"
restic ls --recursive "$snapshot" /data/media > "$dump.files"
missing=0
while read -r key; do
  grep -qxF "/data/media/$key" "$dump.files" || { echo "Missing file: $key" >&2; missing=1; }
done < "$dump.keys"
[ "$missing" = 0 ] || exit 1
echo "Media files: $(wc -l < "$dump.keys"), all in the backup. The restore test passed."
sh deploy/ping.sh RESTORE_TEST_PING_URL
