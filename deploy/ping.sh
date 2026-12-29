#!/bin/sh
# Reports a success to the address in a setting of backup.env, if there is one:
#   sh deploy/ping.sh BACKUP_PING_URL
# A service such as healthchecks.io raises the alarm when the report is missing.
# Never fails itself: the backup is done.
set -eu
cd "$(dirname "$0")/.."
# shellcheck disable=SC2016 # expanded in the container
docker compose run --rm -T --entrypoint sh backup -c '
  url=$(printenv "$1") || exit 0
  [ -z "$url" ] || wget -q -T 20 -O /dev/null "$url"' sh "$1" ||
  echo "$1 could not be reached." >&2
