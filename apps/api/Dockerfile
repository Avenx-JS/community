# The API, and the migration runner (node dist/database/migrate.js).
# Build from the repository root, which has the migrations:
#   docker build -f apps/api/Dockerfile .
# The folders keep their places: the runner finds data/ relative to itself.
# The version of CI, whose npm fits the lock file. What runs later is the current Node 24.
FROM node:24.13.0-alpine AS build
WORKDIR /srv/apps/api
COPY apps/api/package.json apps/api/package-lock.json ./
RUN npm ci
COPY apps/api/ ./
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
ENV NODE_ENV=production \
    MEDIA_LOCAL_DIR=/var/lib/community/media
# A new volume mounted here takes over the owner.
RUN mkdir -p "$MEDIA_LOCAL_DIR" && chown -R node:node /var/lib/community
WORKDIR /srv/apps/api
COPY --from=build /srv/apps/api/package.json ./
COPY --from=build /srv/apps/api/node_modules ./node_modules
COPY --from=build /srv/apps/api/dist ./dist
COPY data/migrations /srv/data/migrations
USER node
EXPOSE 3000
# Run it with an init process (compose: "init: true"). The API ends by sending
# itself SIGTERM again, which has no effect on process 1.
CMD ["node", "dist/main"]
