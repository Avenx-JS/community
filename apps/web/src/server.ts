import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  createWebRequestFromNodeRequest,
  isMainModule,
} from '@angular/ssr/node';
import { readFile } from 'node:fs/promises';
import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import type { RenderContext } from './app/core/rendering/render-context';

// The Node process behind nginx (deploy/nginx/community.conf). It renders pages
// and nothing else: nginx serves the files of the build and /api itself.
// Settings: README.md, "Rendering".

const HEALTH_PATH = '/_health';
/** All that a rendering may depend on: every visitor gets the page of a guest. */
const FORWARDED = ['x-forwarded-for', 'x-forwarded-proto'];
const KEPT_HEADERS = new Set(['host', ...FORWARDED]);

const running = isMainModule(import.meta.url);

const publicUrl = new URL(readSetting('WEB_PUBLIC_URL', 'http://localhost:4200'));
const apiUrl = readSetting('API_INTERNAL_URL', 'http://127.0.0.1:3000').replace(/\/+$/, '');
const renderTimeoutMs = Number(process.env['RENDER_TIMEOUT_MS'] || 10_000);
if (!Number.isInteger(renderTimeoutMs) || renderTimeoutMs <= 0) {
  throw new Error('RENDER_TIMEOUT_MS must be a positive integer');
}

const engine = new AngularNodeAppEngine({
  allowedHosts: [publicUrl.hostname],
  // Without x-forwarded-for, Angular would not render a request that has it.
  trustProxyHeaders: FORWARDED,
});

async function respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
  response.setHeader('Cache-Control', 'private, no-cache');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  if (request.url === HEALTH_PATH) {
    response.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
    return;
  }

  for (const name of Object.keys(request.headers)) {
    if (!KEPT_HEADERS.has(name)) {
      delete request.headers[name];
    }
  }
  let page: Request;
  try {
    page = new Request(createWebRequestFromNodeRequest(request, FORWARDED), {
      signal: AbortSignal.timeout(renderTimeoutMs),
    });
  } catch {
    response.writeHead(400, { 'Content-Type': 'text/plain' }).end('Bad request');
    return;
  }

  let failed = false;
  const context: RenderContext = {
    apiUrl,
    publicOrigin: publicUrl.origin,
    fail: () => (failed = true),
  };
  const rendered = await engine.handle(page, context);
  if (!rendered) {
    response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    return;
  }
  // Complete before the status is sent: rendering can still fail.
  const body = await rendered.text();
  if (failed) {
    // The error handler has logged why.
    await respondWithoutRendering(response);
    return;
  }
  rendered.headers.forEach((value, name) => response.setHeader(name, value));
  response.writeHead(rendered.status).end(body);
}

/** The browser renders the page instead, and crawlers come back later. */
async function respondWithoutRendering(response: ServerResponse): Promise<void> {
  const page = await readFile(
    resolve(import.meta.dirname, '../browser/index.csr.html'),
    'utf8',
  ).catch(() => 'Temporarily unavailable');
  response
    .writeHead(503, { 'Content-Type': 'text/html;charset=UTF-8', 'Retry-After': '30' })
    .end(page);
}

/** Also used by "ng serve". */
export const reqHandler = createNodeRequestHandler(async (request, response) => {
  try {
    await respond(request, response);
  } catch (error) {
    console.error('Rendering failed:', error);
    if (response.headersSent) {
      response.destroy();
    } else {
      await respondWithoutRendering(response);
    }
  }
});

if (running) {
  const port = Number(process.env['PORT'] || 4000);
  const server = createServer((request, response) => {
    void reqHandler(request, response);
  });
  // Angular catches uncaught errors, which would hide that nothing listens.
  server.once('error', (error) => {
    console.error(error);
    process.exit(1);
  });
  server.listen(port, () => console.log(`Rendering ${publicUrl.origin} on port ${port}`));
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => {
      server.close(() => process.exit(0));
      server.closeIdleConnections();
    });
  }
}

/** The development default does not apply to a deployment, where it would only look right. */
function readSetting(name: string, developmentDefault: string): string {
  const value = process.env[name];
  if (value) {
    return value;
  }
  if (running) {
    throw new Error(`${name} must be set`);
  }
  return developmentDefault;
}
