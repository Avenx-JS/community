#!/bin/sh
# Replaces the database and the media with those of a backup:
#   sh deploy/restore.sh <snapshot>
# List the snapshots with: docker compose run --rm backup snapshots
# Backs up the current state first, so that a wrong snapshot can be undone.
# SKIP_BACKUP=1 leaves that out, for a database that is broken or empty.
# See docs/deployment.md.
set -eu
cd "$(dirname "$0")/.."
snapshot=${1:?Usage: sh deploy/restore.sh <snapshot>}
umask 077
mkdir -p backups
exec 9>backups/.lock
flock -n 9 || { echo 'A backup is running.' >&2; exit 1; }

dump=backups/restore.sql
trap 'rm -f "$dump"' EXIT
restic() { docker compose run --rm -T backup --retry-lock 10m "$@"; }

# The ID, because "latest" is another one after the backup below.
snapshot=$(restic snapshots --json "$snapshot" | sed -n 's/.*"id":"\([0-9a-f]*\)".*/\1/p')
[ -n "$snapshot" ] || { echo 'There is no such snapshot.' >&2; exit 1; }

# Read and checked completely before anything is stopped or replaced.
restic dump "$snapshot" /data/db/community.sql > "$dump"
tail -n 1 "$dump" | grep -q '^-- Dump completed' || { echo 'The dump is incomplete.' >&2; exit 1; }

docker compose stop api
if [ "${SKIP_BACKUP:-}" != 1 ]; then
  BEFORE_RESTORE=1 sh deploy/backup.sh || {
    docker compose start api
    echo 'The current state could not be backed up, so nothing was replaced.' >&2
    echo 'SKIP_BACKUP=1 restores without a backup.' >&2
    exit 1
  }
fi
docker compose up -d --wait db redis
# shellcheck disable=SC2016 # expanded in the container
docker compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot' < "$dump"
restic restore "$snapshot:/data/media" --target /data/media --delete
# The API runs as this user ("node"); a new volume belongs to root.
docker compose run --rm -T --entrypoint chown backup -R 1000:1000 /data/media
# Caches and queued jobs belong to the replaced data.
docker compose exec -T redis redis-cli FLUSHALL

# The backup may be older than the code.
docker compose run --rm -T migrate
docker compose up -d --wait
echo "Restored $snapshot."
