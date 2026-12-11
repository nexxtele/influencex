/**
 * Cloudflare Worker — D1 smoke + Vite SPA static assets.
 *
 * - `/healthz`, `/readyz` → JSON health against D1 (`env.DB`)
 * - `/api/*` → clear “API not on Workers yet” JSON (not a fake success)
 * - everything else → `env.ASSETS` (client/dist), SPA fallback to `/index.html`
 *
 * Pure ESM so the Workers scripts API can upload without Node createRequire.
 */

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
    // Fallback HTML if assets binding is missing (misconfigured deploy).
    return new Response(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>InfluenceX</title>
<style>body{font-family:ui-sans-serif,system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1220;color:#e8eefc}main{max-width:36rem;padding:2rem;text-align:center}a{color:#8ec5ff}</style></head>
<body><main><h1>InfluenceX</h1><p>Static assets binding is not configured on this Worker.</p><p><a href="/healthz">/healthz</a> · <a href="/readyz">/readyz</a></p></main></body></html>`,
      { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
    );
  }

  const url = new URL(request.url);
  let res = await env.ASSETS.fetch(request);

  // SPA / HashRouter: unknown paths still get the shell so the client can boot.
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
      return json({
        error: 'api_not_on_workers',
        message: 'The InfluenceX JSON API still runs on Cloud Run. This Worker serves the SPA + D1 health checks only.',
        path: url.pathname,
        health: ['/healthz', '/readyz'],
      }, 501);
    }

    return serveAssets(request, env);
  },
};
