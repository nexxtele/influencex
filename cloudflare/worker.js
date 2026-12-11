/**
 * Cloudflare Worker — D1-backed auth + post-login SPA APIs + Vite assets.
 *
 * - `/healthz`, `/readyz` → JSON health against D1 (`env.DB`)
 * - `/api/auth/*` → login/logout/me/workspaces (auth-api.js)
 * - `/api/changelog` → public What's new (baked from docs/CHANGELOG.md)
 * - Critical post-login APIs → campaigns/pipeline/discovery/outreach/agents/… (app-api.js)
 * - other `/api/*` → 501 with honest code
 * - `/help` → searchable static HTML help (help-page.js; not SPA)
 * - everything else → `env.ASSETS` (client/dist), SPA fallback to `/index.html`
 */

import { handleAuthApi } from './auth-api.js';
import { handleAppApi } from './app-api.js';
import { helpHtmlResponse } from './help-page.js';
import { handleChangelogApi } from './changelog-api.js';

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

    if (path === '/help') {
      return helpHtmlResponse();
    }

    if (path === '/api' || path.startsWith('/api/')) {
      try {
        const changelogRes = handleChangelogApi(request, path);
        if (changelogRes) return changelogRes;

        const authRes = await handleAuthApi(request, env);
        if (authRes) return authRes;

        const appRes = await handleAppApi(request, env, path);
        if (appRes) return appRes;

        return json({
          error: 'api_not_on_workers',
          code: 'WORKERS_UNSUPPORTED',
          message: 'This Express route is not adapted for Cloudflare Workers yet. Auth + campaigns/pipeline/discovery/outreach reads work; scrapers, email send, agents run, and schedulers need Node/Containers.',
          path: url.pathname,
        }, 501);
      } catch (e) {
        return json({
          error: e?.message || String(e),
          code: 'WORKER_INTERNAL',
        }, 500);
      }
    }

    return serveAssets(request, env);
  },
};
