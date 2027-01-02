# Personal data

What the platform stores about people, why, and for how long, as the code does it on
2027-01-02. The privacy policy (`apps/web/src/app/features/legal`) is written from this
document. **A change that stores something new about a person, keeps it longer or sends
it elsewhere updates both.**

**Status:** draft. The maintainers have not reviewed it, and it is not legal advice. What
they have to decide is under [Open points](#open-points).

"Account deletion" is `DELETE /users/me`
([rules](../apps/api/README.md#deleting-your-own-account)): it anonymises the row in
`users`, deletes private state and keeps what others rely on. Periods are the defaults of
the code; environment variables can change those that name one.

## In the database

The schema is [`data/community.sql`](../data/community.sql).

| Data | Tables | Why | How long | After account deletion |
| --- | --- | --- | --- | --- |
| Username, email address, password hash (Argon2id, older ones scrypt), platform role, dates of registration and confirmation | `users` | Sign in, reach the member, show who wrote something | As long as the account | Username and email become placeholders, the hash an invalid value. The ID, role and both dates stay |
| Display name, biography, avatar | `users`, `media` | Public profile, by choice | Until changed or removed | Deleted |
| Time of the last request, accurate to 5 minutes (`USER_ACTIVITY_WRITE_INTERVAL_SECONDS`) | `users.last_seen_at` | Statistics and account details for administrators | Overwritten by the next one | Deleted |
| Preferences, with time zone and language | `user_preferences` | Apply the member's choices | As long as the account | Deleted |
| Communities joined, notification settings, muted communities, user flairs | `community_subscriptions`, `community_notification_preferences`, `community_mutes`, `community_user_flairs` | Feed, membership, notifications | Until the member changes it | Deleted |
| Join requests with their message, invitations to moderate | `community_join_requests`, `community_moderator_invites` | Let moderators decide on access | Requests stay after the decision; an invitation until answered or revoked | Deleted |
| Follows (public), blocks | `user_follows`, `user_blocks` | Feed, notifications, protection from contact | Until undone | Deleted in both directions |
| Saved and hidden posts, saved comments | `saved_posts`, `hidden_posts`, `saved_comments` | The member's own lists | Until undone, or the content is deleted | Deleted |
| Posts, comments and their earlier versions | `posts`, `comments`, `post_revisions`, `comment_revisions` | The content of the platform. Who can read a post or comment can read its earlier versions | Until the author deletes it. Deleting a post deletes its comments, a comment its replies | **Kept**, shown as by a deleted user |
| Votes | `votes` | Scores, one vote per member. Others see totals only | Until withdrawn; a vote on deleted content stays | **Kept** |
| Uploaded files with type, size and dimensions | `media`, files in `media_data` | Posts, avatars, community images | Until the post is deleted or the image replaced, then removed by the next sweep (5 minutes). Never posted: 24 hours (`MEDIA_PENDING_TTL_HOURS`) | Avatar and unused uploads deleted. Files in posts **kept** |
| Communities created or moderated | `communities`, `community_moderators` | Who is responsible for a community; public | Deleting a community hides it and keeps the row | Kept. An owner has to transfer or delete the community first |
| Notifications, with a short excerpt of the content | `notifications` | The inbox | **No limit**, until the member deletes them | Deleted. Those of others about the member stay |
| Sessions: token hash, start, last use, network of the IP address (`/24`, IPv6 `/48`), browser identification | `auth_sessions` | Stay signed in, recognise a foreign session | Deleted on sign-out. Ends after 30 days at most, but the **expired row stays** | Deleted |
| Hashes of refresh tokens | `auth_refresh_tokens` | Detect a stolen token | **No limit**, also used and expired ones | Revoked, the rows **stay** |
| Hashes of codes to confirm an address (24 hours), reset a password (1 hour) or sign in an app (5 minutes); the address a code was sent to, or a new address | `email_verification_tokens`, `email_changes`, `password_reset_tokens`, `auth_app_codes` | Prove that the member owns the address or started the sign-in | Codes stop working after these times, the **rows stay**. A pending change is deleted once it is confirmed or cancelled | Deleted |
| Browser push subscriptions: address at the push service, keys, browser identification | `push_subscriptions` | Notifications in the browser, by choice | Until turned off, or the push service reports the subscription as gone or fails 5 times in a row (`PUSH_MAX_FAILURES`). Paused, but kept, after sign-out | Deleted |
| Tickets for the live stream (hash) | `notification_stream_tickets` | Open the stream without a token in the address | About an hour after they expire | Deleted |
| Accepted versions of community rules | `community_rule_acceptances` | Prove the acceptance | **No limit** | **Kept** |
| Reports: who reported whom, reason, description, decision | `user_reports` | Moderation | **No limit**, withdrawn ones included | **Kept** |
| Suspensions and bans with reasons, community bans | `user_restrictions`, `community_bans` | Enforce the rules, prevent evasion | **No limit**, ended ones included | **Kept** |
| Appeals with the original decision | `appeals` | Review decisions | **No limit** | **Kept** |
| Messages between members and moderators | `modmail_threads`, `modmail_messages` | Contact with a moderator team | **No limit** | **Kept** |
| Moderators' notes about members | `community_user_notes` | Shared memory of a moderator team; never shown to the member | **No limit**; a deleted note is hidden only | **Kept** |
| Logs of moderators' and administrators' actions | `community_moderation_actions`, `admin_actions` | Accountability | **No limit**, [on purpose](../apps/api/README.md#administrative-action-audit-log) | **Kept**, with the usernames of that time |
| Data exports, a copy of the member's data | `data_exports` | Right of access | Content: until downloaded once, or 24 hours (`DATA_EXPORT_TTL_HOURS`). The record of the request stays | Deleted |

`auth_rate_limits` is not written in production: the limits are in Redis.

## Outside the database

| Data | Where | Why | How long |
| --- | --- | --- | --- |
| Keyed hashes (HMAC-SHA-256) of IP address, account, username, email address or token, with request times | Redis, `rl:*` ([code](../apps/api/src/auth/auth-rate-limit.service.ts)) | Limit abuse and password guessing | The window of the limit: a minute to a day |
| Account ID and token hash | Redis, `session:*` | Fewer database reads | 5 minutes |
| Emails waiting to be sent: address and text, codes included | Redis, queue ([code](../apps/api/src/queues/email-queue.service.ts)) | Send again after a failure | Until sent. After 5 failed attempts it **stays**, up to 1,000 emails |
| Access log: full IP address, time, address of the request (with search terms), browser identification | Log of the container `proxy`. nginx writes it by default, [`community.conf`](../deploy/nginx/community.conf) does not turn it off | Operation and security | **By size, not time**: 5 files of 10 MB ([`docker-compose.prod.yml`](../docker-compose.prod.yml)) |
| Error log: method, route and status, without personal data. Exception: the recipient of an email that could not be sent | Log of the container `api` | Find errors | The same |
| Encrypted copy of the database and the uploaded files | Backup bucket ([`backup.sh`](../deploy/backup.sh)) | Recover from a loss | All of 7 days, then 7 daily, 5 weekly and 6 monthly ones: about 6 months. After that, as long as the bucket keeps old versions ([at least 30 days](deployment.md#hosting)) |

## In the browser

| Name | Kind | Content | How long |
| --- | --- | --- | --- |
| `refresh_token` | Cookie, `HttpOnly`, `SameSite=Strict`, sent to `/api/auth` only | Keeps the member signed in | Until sign-out, 30 days at most |
| `theme` | `localStorage` | Light or dark, if chosen | Until set to "System" |
| `push-subscription` | `localStorage` | Address of the push subscription and the account ID, if browser notifications are on | Until they are turned off |

The access token is only in memory. The
[Content Security Policy](../deploy/nginx/web-headers.conf) allows no content from other
origins, and there are no analytics and no advertising.

## Who receives it

| Receiver | What |
| --- | --- |
| Everyone | Username, profile, join date, follows, posts and comments in public communities with their earlier versions, communities created or moderated |
| Moderators of a community | Its members, join requests, reports, removed content, messages and notes |
| Administrators | Account details without the email address, reports, restrictions, appeals, logs |
| Operators of the server | Everything above and the email addresses |
| Hosting provider | Runs the server |
| Email provider | Address and text of every email |
| Backup storage | Encrypted backups only |
| Push service of the browser (Google, Mozilla, Microsoft, Apple) | When a notification is sent; its text is encrypted end to end |

## Data requests

| Request | API | Web client |
| --- | --- | --- |
| Copy | `POST /users/me/export`, then `GET /users/me/export/:id` ([rules](../apps/api/README.md#exporting-your-data)). Also for suspended and banned accounts | **No page** |
| Deletion of the account | `DELETE /users/me` with the password. Refused for suspended and banned accounts, owners of a community and the last administrator | **No page**; part of [#171](https://github.com/Avenx-JS/community/issues/171) |
| Deletion of a post | `DELETE /posts/:id` | On the post |
| Deletion of a comment | `DELETE /comments/:id` | **No button** |

**The export leaves out** data that belongs to the member: follows, earlier versions of
posts and comments, accepted community rules, suspensions and bans, and the uploaded
files themselves (it lists them). It also leaves out, on purpose, what others wrote
about the member: reports, moderators' notes and reasons. Nobody can create an export
for another account, so a request by email has to be answered by hand.

After a restore, accounts that were deleted since the backup
[have to be deleted again](deployment.md#restoring-a-backup).

## Open points

To fill in, in `apps/web/src/app/features/legal/legal-details.ts`. Until every value is
there, both pages say that they are a draft and stay out of search engines:

- Operator, postal address and contact for data requests
- Hosting, email and backup providers, and the countries they store data in
- Legal basis of each purpose, and the supervisory authority for complaints
- Minimum age
- Liability, governing law and place of jurisdiction
- Date of the maintainers' review

To decide, because the policy can only describe what happens today:

1. **Requests without a page.** Until the web client has one, somebody has to read the
   contact address, check who is asking and answer.
2. **No time limit** for the entries in bold above. Expired sessions, refresh tokens and
   codes serve no purpose any more; the API README leaves it to "periodic database
   maintenance", which [`deploy/`](../deploy) does not do.
3. **The access log** has full IP addresses without a time limit. The
   [API README](../apps/api/README.md#data-classification-errors-and-logging) asks for no
   query strings and 30 days at most.
4. **Undelivered emails** keep an address and a code in Redis.
5. **Suspended and banned members** cannot delete their account.
6. **Videos** keep the metadata of their file, possibly with a location. Images do not.
7. **Consent.** Registration links to both pages but does not record which version
   somebody accepted, as community rules do.
