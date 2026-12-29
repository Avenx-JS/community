#!/bin/sh
# Deploys the commit that is checked out: sh deploy/deploy.sh
# Stops at the first failure. Until the last step the previous version keeps
# running, so a failed build, backup or migration takes nothing down.
# SKIP_BACKUP=1 leaves the backup out. See docs/deployment.md.
set -eu
cd "$(dirname "$0")/.."

step() { printf '\n==> %s\n' "$*"; }

step "Deploying $(git log -1 --format='%h %s')"
docker compose config --quiet

step 'Building the images'
docker compose build --pull api proxy web

step 'Starting MySQL and Redis'
docker compose up -d --wait db redis

if [ "${SKIP_BACKUP:-}" = 1 ]; then
  step 'Skipping the backup (SKIP_BACKUP=1)'
else
  step 'Backing up before the migrations'
  sh deploy/backup.sh
fi

step 'Applying migrations'
docker compose run --rm -T migrate

step 'Starting the new version'
docker compose up -d --wait

step 'Deployed'
docker compose ps
