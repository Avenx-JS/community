## What this changes

<!-- Briefly describe your changes. -->

## Related issue

Closes #

## How was this verified?

<!-- List the commands you actually ran and their results. -->

## Checklist

<!-- Delete the section of an app you did not change. -->

- [ ] Tests added or updated where appropriate
- [ ] Only the files I changed were formatted
- [ ] Documentation updated where behavior changed
- [ ] No secrets, tokens, email addresses or moderator identities are exposed in responses or logs

### API (`apps/api`)

- [ ] `npm test`, `npm run test:e2e` and `npm run lint` pass
- [ ] New or changed routes are documented with the OpenAPI decorators
- [ ] `apps/api/README.md` updated where behavior changed
- [ ] If the schema changed: a new migration, `data/community.sql` and `enum-history.ts` updated, and the MySQL specs run (`MYSQL_INTEGRATION_TEST=true`), as described in [CONTRIBUTING.md](../CONTRIBUTING.md#database-changes)

### Web client (`apps/web`)

- [ ] `npm run lint`, `npm run build` and `npm test -- --watch=false` pass
- [ ] UI changes work with the keyboard and on small screens; screenshots are attached
