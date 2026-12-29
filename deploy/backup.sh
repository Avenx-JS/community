#!/bin/sh
# Backs up MySQL and the uploaded media, encrypted, to the restic repository of
# backup.env, and removes backups past their retention. See docs/deployment.md.
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p backups
# BEFORE_RESTORE=1 is for restore.sh, which holds the lock itself.
if [ "${BEFORE_RESTORE:-}" != 1 ]; then
  exec 9>backups/.lock
  flock -n 9 || { echo 'Another backup is running.' >&2; exit 1; }
fi

dump=backups/community.sql
trap 'rm -f "$dump"' EXIT

# The database first: a file uploaded after the dump is then only surplus. The
# other way round, the dump could name a file that the backup lacks.
# shellcheck disable=SC2016 # expanded in the container
docker compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot \
  --single-transaction --quick --triggers --no-tablespaces --set-gtid-purged=OFF \
  --add-drop-database --databases "$MYSQL_DATABASE"' > "$dump"
tail -n 1 "$dump" | grep -q '^-- Dump completed' || { echo 'The dump is incomplete.' >&2; exit 1; }

# The restore test locks the repository for a while.
restic() { docker compose run --rm -T backup --retry-lock 10m "$@"; }
restic backup --host community /data/db/community.sql /data/media
# Before a restore nothing is removed: it could be the backup to restore.
if [ "${BEFORE_RESTORE:-}" != 1 ]; then
  # Every backup of the last week, not only the newest of each day: after a failed
  # migration, a second deployment must not replace the backup from before it.
  restic forget --host community --keep-within 7d --keep-daily 7 --keep-weekly 5 --keep-monthly 6 --prune
fi
sh deploy/ping.sh BACKUP_PING_URL
