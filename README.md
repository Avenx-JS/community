# community
Official Avenx.js community platform

- [`apps/api`](apps/api/README.md): the REST API (NestJS, MySQL)
- [`apps/web`](apps/web/README.md): the web client (Angular)

## Deployment

[`docs/deployment.md`](docs/deployment.md) describes the production server: setup,
deployments, migrations, backups and restore. This section explains how the parts fit
together, and what to respect in another setup.

The web client and the API share one origin:

| Path | Served by |
| --- | --- |
| `/api/...` | The API. The proxy strips the prefix: `/api/posts/:id` is `GET /posts/:id` |
| Files of the web client | nginx, from disk |
| Everything else | A page. A Node process renders the public ones for a guest; the browser renders the others ([why](docs/architecture/web-rendering.md)) |

So `/posts/:id` is always a page and `/api/posts/:id` always the API. The API
itself knows nothing of the prefix; its routes and documentation leave it out.

[`deploy/nginx/community.conf`](deploy/nginx/community.conf) is the nginx
configuration. To run it locally, with the API running on port 3000 of the host
(or in a container: `docker compose --profile api up --build api`):

```bash
cd apps/web
npm install
npm run build
cd ../..
docker compose --profile proxy up proxy web
```

The platform is then at `http://localhost:8080` (`PROXY_PORT`). `web` is the Node
process, `apps/web/dist/web/server/server.mjs`. Its settings are environment
variables:

| Variable | Meaning |
| --- | --- |
| `WEB_PUBLIC_URL` | Required. The address visitors use, such as `https://community.example`. The process answers no other host, and canonical URLs start with it |
| `API_INTERNAL_URL` | Required. Where the process reaches the API, without the proxy and without `/api` |
| `PORT` | Default `4000` |
| `RENDER_TIMEOUT_MS` | Default `10000`. Keep it below `proxy_read_timeout` in nginx |

In a deployment (`docker-compose.prod.yml` does all of this):

- **Only nginx may reach the Node process.** It trusts `X-Forwarded-For`, so anyone
  else could get around the rate limits. It publishes no port in
  `docker-compose.yml` for this reason.
- Build once, and give nginx `dist/web/browser` and the process all of `dist/web`
  **from the same build**: a page names the files of its own build. Restart the
  process after a new build.
- Limit the memory of the process and watch `GET /_health` on its own port, as
  `docker-compose.yml` does. If it is down, nginx answers with status `503` and the
  browser renders the pages, so visitors can go on but search engines wait.
- Outside Docker, change `resolver` and the address `http://web:4000` in
  `community.conf`, and the address of the API in `upstream-host.conf`.
- Set `TRUST_PROXY_HOPS` for the API, `1` behind this nginx alone, `2` with
  a TLS proxy in front of it. The same value
  holds for requests of the Node process, which passes `X-Forwarded-For` on
  unchanged.
- Serve it over HTTPS: the refresh token cookie of the web client is `Secure`. Its
  path is `/api/auth`; set `AUTH_COOKIE_PATH` if the API has another prefix
  ([details](apps/api/README.md#browser-clients-the-refresh-token-cookie)).
- A proxy of your own must pass `Host` on unchanged, port included.
- Leave `CORS_ORIGINS` unset in production. Requests from the client are
  same-origin and need no CORS.
- Point health checks that go through nginx at `/api/health` and
  `/api/health/ready`. Without the prefix they get a page of the web client.
- [`deploy/nginx/web-headers.conf`](deploy/nginx/web-headers.conf) has the Content
  Security Policy and the other security headers of the web client. If
  `MEDIA_PUBLIC_BASE_URL` is set, add its origin to `img-src` and `media-src` there.
- The configuration listens on plain HTTP. Terminate TLS in front of it (as
  [`deploy/caddy/Caddyfile`](deploy/caddy/Caddyfile) does) or add it there, and send
  `Strict-Transport-Security` from that place: the API's own header does not cover the
  web client's pages.

In development `npm start` in `apps/web` proxies `/api` in the same way.

## Contributing

Contributions are welcome. Please read the [contributing guide](CONTRIBUTING.md)
and follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report security
vulnerabilities privately, as described in the [security policy](SECURITY.md).
Maintainers work according to the [maintainer guidelines](MAINTAINER_GUIDE.md).

## License

[MIT](LICENSE)
