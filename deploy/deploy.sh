#!/bin/sh
# Deploys the commit that is checked out: sh deploy/deploy.sh
# Stops at the first failure. Until the last step the previous version of the
# platform keeps running, so a failed build, backup or migration does not take it
# down. Only a new image of MySQL or Redis restarts that service before.
# SKIP_BACKUP=1 leaves the backup out. See docs/deployment.md.
set -eu
cd "$(dirname "$0")/.."

step() { printf '\n==> %s\n' "$*"; }

step "Deploying $(git log -1 --format='%h %s')"
docker compose config --quiet

step 'Building the images'
docker compose build --pull api proxy web

# With the MySQL that is running: the next steps may replace it with a newer one,
# which upgrades the data directory for good.
project=$(docker compose config | sed -n 's/^name: //p')
backed_up=
if [ "${SKIP_BACKUP:-}" = 1 ]; then
  step 'Skipping the backup (SKIP_BACKUP=1)'
elif [ -n "$(docker compose ps -q --status running db)" ]; then
  step 'Backing up'
  sh deploy/backup.sh
  backed_up=1
elif [ -n "$(docker volume ls -q --filter "name=^${project}_db_data$")" ]; then
  echo 'MySQL has data but is not running, so it cannot be backed up.' >&2
  echo 'Start it with "docker compose start db", or set SKIP_BACKUP=1.' >&2
  exit 1
fi

step 'Getting updates of the other images'
docker compose pull --ignore-buildable
docker compose run --rm -T --no-deps tls caddy validate --config /etc/caddy/Caddyfile

step 'Starting MySQL and Redis'
docker compose up -d --wait db redis

if [ "${SKIP_BACKUP:-}" != 1 ] && [ -z "$backed_up" ]; then
  step 'First deployment: checking that a backup works'
  sh deploy/backup.sh
fi

step 'Applying migrations'
docker compose run --rm -T migrate

step 'Starting the new version'
docker compose up -d --wait
# Compose does not notice a change in the Caddyfile.
docker compose restart tls

step 'Deployed'
docker compose ps
