# community
Official Avenx.js community platform

- [`apps/api`](apps/api/README.md): the REST API (NestJS, MySQL)
- [`apps/web`](apps/web/README.md): the web client (Angular)

## Deployment

The web client and the API share one origin:

| Path | Served by |
| --- | --- |
| `/api/...` | The API. The proxy strips the prefix: `/api/posts/:id` is `GET /posts/:id` |
| Everything else | The web client: its files, and `index.html` for every other path |

So `/posts/:id` is always a page and `/api/posts/:id` always the API. The API
itself knows nothing of the prefix; its routes and documentation leave it out.

[`deploy/nginx/community.conf`](deploy/nginx/community.conf) is the nginx
configuration. To run it locally, with the API running on port 3000 of the host:

```bash
cd apps/web
npm install
npm run build
cd ../..
docker compose --profile proxy up proxy
```

The platform is then at `http://localhost:8080` (`PROXY_PORT`). In a deployment:

- Set `TRUST_PROXY_HOPS` for the API, `1` behind this nginx alone.
- Serve it over HTTPS: the refresh token cookie of the web client is `Secure`. Its
  path is `/api/auth`; set `AUTH_COOKIE_PATH` if the API has another prefix
  ([details](apps/api/README.md#browser-clients-the-refresh-token-cookie)).
- A proxy of your own must pass `Host` on unchanged, port included.
- Leave `CORS_ORIGINS` unset in production. Requests from the client are
  same-origin and need no CORS.
- Point health checks that go through nginx at `/api/health` and
  `/api/health/ready`. Without the prefix they get the web client's
  `index.html`, which is always `200`.
- nginx sets the Content Security Policy and the other security headers of the
  web client. If `MEDIA_PUBLIC_BASE_URL` is set, add its origin to `img-src` and
  `media-src` there.
- The configuration listens on plain HTTP. Terminate TLS in front of it or add
  it there, and send `Strict-Transport-Security` from that place: the API's own
  header does not cover the web client's pages.

In development `npm start` in `apps/web` proxies `/api` in the same way.

## Contributing

Contributions are welcome. Please read the [contributing guide](CONTRIBUTING.md)
and follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report security
vulnerabilities privately, as described in the [security policy](SECURITY.md).
Maintainers work according to the [maintainer guidelines](MAINTAINER_GUIDE.md).

## License

[MIT](LICENSE)
