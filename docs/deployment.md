# Deployment

The platform runs on one Linux server with Docker Compose:

```
browser ── tls (Caddy, HTTPS) ── proxy (nginx) ─┬─ /api/...  → api ── db (MySQL), redis
                                                ├─ files     → from the image
                                                └─ pages     → web ── api
```

`docker-compose.yml` describes the services, and `docker-compose.prod.yml` adds
what production needs. Only `tls` is reachable from outside.

| File on the server | Holds | Template |
| --- | --- | --- |
| `.env` | Domain, database passwords | [`deploy/sample.env`](../deploy/sample.env) |
| `api.env` | Settings of the API: email, Web Push, limits | [`deploy/sample.api.env`](../deploy/sample.api.env) |
| `backup.env` | Backup destination and its keys | [`deploy/sample.backup.env`](../deploy/sample.backup.env) |

Git ignores all three. Keep a copy in a password manager: a new server needs
them, and without `RESTIC_PASSWORD` no backup can be read.

## Hosting

One server, because the platform has no load yet that needs more, and every part
of it runs in a container, so a move is a restore on another server. Any provider works
that offers:

- a virtual server with Ubuntu 24.04 or Debian 12, x86-64 or ARM, 2 CPUs, 4 GB of
  memory and 40 GB of disk, in the EU or Switzerland because it stores personal data
- a public IPv4 address and, ideally, IPv6
- a firewall

Two services come from outside:

- **Email:** any provider with SMTP. The API does not start in production without one.
- **Backups:** an S3-compatible bucket, with another provider or at least in another
  location, so that losing the server or its account does not take the backups too.
  Create it with versioning and Object Lock, with a default retention of 30 days. The
  server can delete its own backups; with the lock, somebody who takes it over cannot
  destroy the last 30 days. Let a lifecycle rule remove old versions after that.
- **Alerts:** a service that notices when a report is missing, such as
  [healthchecks.io](https://healthchecks.io).

## Setting up a server

1. **Firewall.** Allow TCP 22, 80 and 443 and UDP 443. Use the provider's firewall:
   ports that Docker publishes bypass `ufw`.

2. **Access and updates.** Allow SSH with a key only, and let the system install its
   security updates. As root, after your key is in `~/.ssh/authorized_keys` and works:

   ```bash
   printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\n' > /etc/ssh/sshd_config.d/00-keys-only.conf
   sshd -t && systemctl reload ssh
   apt-get install -y unattended-upgrades
   dpkg-reconfigure -f noninteractive unattended-upgrades
   ```

   Keep this session open until a login in a second one has worked.

3. **DNS.** Point `community.avenx-js.com` at the server with an `A` record, and an
   `AAAA` record if it has IPv6. Wait until `dig +short community.avenx-js.com` shows
   the address: without it there is no certificate.

4. **Docker and a user.** Install Docker Engine (27 or later, for IPv6) with the Compose
   plugin (2.24 or later) from
   [Docker's repository](https://docs.docker.com/engine/install/). Then, as root:

   ```bash
   adduser --disabled-password --gecos '' deploy
   usermod -aG docker deploy
   git clone https://github.com/Avenx-JS/community.git /opt/community
   chown -R deploy:deploy /opt/community
   ```

   Members of the group `docker` have the rights of root. Run everything below as
   `deploy` (`su - deploy`), in `/opt/community`.

5. **Settings.** Copy the templates and fill them in:

   ```bash
   cp deploy/sample.env .env
   cp deploy/sample.api.env api.env
   cp deploy/sample.backup.env backup.env
   chmod 600 .env api.env backup.env
   openssl rand -hex 32   # once for each password and secret
   ```

6. **Email.** Verify the domain with the provider and publish the SPF, DKIM and DMARC
   records it names, or messages end up in spam. Put its SMTP settings into `api.env`.

7. **Backup repository.** Create it once. The directory must exist before, or Docker
   creates it for root, and the backups cannot write to it:

   ```bash
   mkdir -p backups
   docker compose run --rm backup init
   ```

8. **First deployment:**

   ```bash
   sh deploy/deploy.sh
   ```

   MySQL creates the schema from `data/community.sql` on its first start. The first
   request to the domain can take a few seconds, until the certificate is there.

9. **Check it** from another computer:

   ```bash
   curl -I https://community.avenx-js.com/
   curl https://community.avenx-js.com/api/health/ready
   ```

   Register an account and request a password reset: the message must arrive.

10. **First administrator.** Register the account, then:

    ```bash
    docker compose exec db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot community'
    ```

    ```sql
    UPDATE users SET role = 'admin' WHERE username = '<username>';
    ```

11. **Scheduled backups,** as root:

    ```bash
    cp /opt/community/deploy/systemd/* /etc/systemd/system/
    systemctl daemon-reload
    systemctl enable --now community-backup.timer community-restore-test.timer
    ```

12. **Alerts.** Create two checks at the alert service, one that expects a report every
    day and one every week, each with some hours of grace. Put their addresses into
    `backup.env` as `BACKUP_PING_URL` and `RESTORE_TEST_PING_URL`, then run
    `sh deploy/backup.sh` and see that the first one arrives.

## Deploying a new version

```bash
git pull
sh deploy/deploy.sh
```

The script builds the images, backs up, gets updates of Caddy, MySQL and Redis, applies
the migrations and starts the new version, and stops at the first failure. Until the
last step the previous version keeps running. The last step interrupts the platform for
some seconds, while the containers are replaced. An update of MySQL or Redis restarts
them before the migrations, which is a second short interruption.

Deploy at least once a month, also without a new version: this is how those three and
the base images get their security updates.

**A new MySQL version** (another number in `docker-compose.yml`) upgrades the data
directory, and the old version cannot read it any more. Going back then means an empty
volume and a restore of the backup from before the deployment.

The previous version runs on the new schema for a moment. A migration that breaks it,
such as dropping a column it reads, needs two deployments: first the code that no
longer uses the column, then the migration.

**After a failed migration** MySQL keeps the statements that ran before the error. The
log names the migration, and its header says whether it can run again. Repair the
schema, or [restore](#restoring-a-backup) the backup the script has just made.

**Going back:** check out the earlier commit and deploy it. Migrations are not undone,
so this works only if the earlier code runs on the current schema. Otherwise restore
the backup from before the deployment as well.

Use the script rather than `docker compose up`, which skips the migrations. After a
reboot the containers start by themselves. Old images fill the disk over time:
`docker image prune` removes them.

## Changing a secret

After a change to `api.env` or `RATE_LIMIT_HASH_SECRET`, run `docker compose up -d`.
MySQL keeps its own copy of the passwords, so change one there first:

```sql
ALTER USER 'community_api'@'%' IDENTIFIED BY '<new password>';
```

For `MYSQL_ROOT_PASSWORD`, change both `'root'@'%'` and `'root'@'localhost'`. Then edit
`.env` and run `docker compose up -d`.

## Backups

Every night at about 03:15 (time zone of the server), and before every deployment,
`deploy/backup.sh` dumps MySQL and stores the dump and the uploaded files in the bucket
with [restic](https://restic.net), encrypted. It keeps every backup of the last 7 days,
then 5 weekly and 6 monthly ones. Redis is left out: it holds caches and short-lived jobs.

```bash
systemctl list-timers 'community-*'               # when they run next
journalctl -u community-backup.service -n 50      # how the last one went
docker compose run --rm backup snapshots          # what is stored
```

**The restore is tested** every Sunday: `deploy/restore-test.sh` loads the latest dump
into a throwaway MySQL server and checks that the backup has every file the database
names. It does not touch the platform. Run it by hand with `sh deploy/restore-test.sh`.

Both report to the addresses in `backup.env` when they have succeeded, so the alert
service notices a failure as well as a server or timer that no longer runs.
`systemctl --failed` shows which one it was.

### Restoring a backup

This replaces the database and all uploaded files. The script stops the API and backs
up the current state first, so restoring that backup undoes the restore.

```bash
docker compose run --rm backup snapshots
sh deploy/restore.sh <snapshot ID>
```

If the database is broken and that backup fails, nothing is replaced. Run it with
`SKIP_BACKUP=1` then: whatever was written after the restored backup is lost.

A restore also brings back what users have deleted since the backup, accounts included,
and sessions they have ended. Delete such accounts again, and if a session may have
been stolen, sign everyone out with `DELETE FROM auth_refresh_tokens` and
`DELETE FROM auth_sessions`.

### Moving to a new server, or replacing a lost one

Set up the server as above with the saved `.env`, `api.env` and `backup.env`, with three
differences:

- In step 7, only create the directory: the repository exists.
- In step 8, run `SKIP_BACKUP=1 sh deploy/deploy.sh`, so that the empty database does
  not become the latest backup.
- After it, restore the backup by its ID with `SKIP_BACKUP=1`, and only then enable the
  timers (step 11).

If the old server still runs, stop it (`docker compose stop api web`) and take a last backup
there first. Change the DNS records before the deployment, because the new server needs them for its
certificate.

## Testing a change to the deployment

```bash
sh deploy/test.sh
```

It deploys to a separate Compose project on this machine (ports 18080 and 18443),
uploads a file, backs up, deletes the data, restores it and deploys a second time, then
removes everything again. `.github/workflows/deployment.yml` runs it on pull requests that change the
deployment or an application. It needs a Linux shell with `flock`; on Windows, use WSL.
