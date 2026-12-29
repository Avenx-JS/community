# The web client in two images from one build: "proxy" (nginx with the files of
# the client) and "web" (the process that renders the pages). A page names the
# files of its own build, so always build and deploy both together.
# Build from the repository root, which has the nginx configuration:
#   docker build -f apps/web/Dockerfile --target web .
# The version of CI, whose npm fits the lock file. What runs later is the current Node 24.
FROM node:24.13.0-alpine AS build
ENV NG_CLI_ANALYTICS=false
WORKDIR /srv/apps/web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci
COPY apps/web/ ./
RUN npm run build

FROM nginx:1.31-alpine AS proxy
COPY deploy/nginx/community.conf /etc/nginx/conf.d/default.conf
COPY deploy/nginx/upstream-container.conf /etc/nginx/conf.d/upstream.conf
COPY deploy/nginx/web-headers.conf /etc/nginx/web-headers.conf
COPY --from=build /srv/apps/web/dist/web/browser /usr/share/nginx/html

FROM node:24-alpine AS web
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /srv/apps/web/dist/web ./
USER node
CMD ["node", "server/server.mjs"]
