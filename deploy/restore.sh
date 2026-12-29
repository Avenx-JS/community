#!/bin/sh
# Replaces the database and the media with those of a backup:
#   sh deploy/restore.sh <snapshot>
# List the snapshots with: docker compose run --rm backup snapshots
# Everything since that backup is lost. See docs/deployment.md.
set -eu
cd "$(dirname "$0")/.."
snapshot=${1:?Usage: sh deploy/restore.sh <snapshot>}
umask 077
mkdir -p backups
exec 9>backups/.lock
flock -n 9 || { echo 'A backup is running.' >&2; exit 1; }

dump=backups/restore.sql
trap 'rm -f "$dump"' EXIT
restic() { docker compose run --rm -T backup "$@"; }

# Read and checked completely before anything is stopped or replaced.
restic dump "$snapshot" /data/db/community.sql > "$dump"
tail -n 1 "$dump" | grep -q '^-- Dump completed' || { echo 'The dump is incomplete.' >&2; exit 1; }

docker compose stop api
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
