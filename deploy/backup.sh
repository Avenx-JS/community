#!/bin/sh
# Backs up MySQL and the uploaded media, encrypted, to the restic repository of
# backup.env, and removes backups past their retention. See docs/deployment.md.
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p backups
exec 9>backups/.lock
flock -n 9 || { echo 'Another backup is running.' >&2; exit 1; }

dump=backups/community.sql
trap 'rm -f "$dump"' EXIT

# The database first: a file uploaded after the dump is then only surplus. The
# other way round, the dump could name a file that the backup lacks.
# shellcheck disable=SC2016 # expanded in the container
docker compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot \
  --single-transaction --quick --triggers --no-tablespaces --set-gtid-purged=OFF \
  --add-drop-database --databases "$MYSQL_DATABASE"' > "$dump"
tail -n 1 "$dump" | grep -q '^-- Dump completed' || { echo 'The dump is incomplete.' >&2; exit 1; }

restic() { docker compose run --rm -T backup "$@"; }
restic backup --host community /data/db/community.sql /data/media
restic forget --host community --keep-daily 7 --keep-weekly 5 --keep-monthly 6 --prune
