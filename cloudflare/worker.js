/**
 * Cloudflare Worker — D1 auth smoke + Vite SPA static assets.
 *
 * - `/healthz`, `/readyz` → JSON health against D1 (`env.DB`)
 * - `/api/auth/login|logout|me|workspaces` (+ google/status) → minimal auth API
 * - other `/api/*` → 501 api_not_on_workers
 * - everything else → `env.ASSETS` (client/dist), SPA fallback to `/index.html`
 */

import { handleAuthApi } from './auth-api.js';

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

async function pingD1(db) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('D1 binding env.DB is missing — check wrangler.toml [[d1_databases]]');
  }
  const row = await db.prepare('SELECT 1 AS ok').first();
  if (!row || Number(row.ok) !== 1) {
    throw new Error('D1 SELECT 1 returned unexpected result');
  }
  return row;
}

async function serveAssets(request, env) {
  if (!env.ASSETS || typeof env.ASSETS.fetch !== 'function') {
    return new Response(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>InfluenceX</title>
<style>body{font-family:ui-sans-serif,system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1220;color:#e8eefc}main{max-width:36rem;padding:2rem;text-align:center}a{color:#8ec5ff}</style></head>
<body><main><h1>InfluenceX</h1><p>Static assets binding is not configured on this Worker.</p><p><a href="/healthz">/healthz</a> · <a href="/readyz">/readyz</a></p></main></body></html>`,
      { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
    );
  }

  const url = new URL(request.url);
  let res = await env.ASSETS.fetch(request);

  if (res.status === 404 && request.method === 'GET') {
    const accept = request.headers.get('accept') || '';
    const looksLikePage = accept.includes('text/html') || !url.pathname.includes('.');
    if (looksLikePage) {
      const indexReq = new Request(new URL('/index.html', url.origin), request);
      res = await env.ASSETS.fetch(indexReq);
    }
  }
  return res;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/health' || path === '/healthz') {
      return json({
        status: 'ok',
        service: 'influencer',
        runtime: 'cloudflare-worker',
        driver: 'd1',
        timestamp: new Date().toISOString(),
      });
    }

    if (path === '/readyz') {
      try {
        const row = await pingD1(env.DB);
        return json({
          status: 'ready',
          checks: { database: { ok: true, kind: 'd1', row } },
        });
      } catch (e) {
        return json({
          status: 'unready',
          checks: { database: { ok: false, error: e.message || String(e) } },
        }, 503);
      }
    }

    if (path === '/api' || path.startsWith('/api/')) {
      const authRes = await handleAuthApi(request, env);
      if (authRes) return authRes;
      return json({
        error: 'api_not_on_workers',
        message: 'This API route is not available on the Cloudflare Worker yet. Auth login/me/logout/workspaces work; other Express routes still run on Cloud Run.',
        path: url.pathname,
        available: [
          '/api/auth/login',
          '/api/auth/logout',
          '/api/auth/me',
          '/api/auth/workspaces',
          '/api/auth/google/status',
        ],
      }, 501);
    }

    return serveAssets(request, env);
  },
};
