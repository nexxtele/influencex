/**
 * Cloudflare Worker entry — D1 readiness smoke surface.
 *
 * Pure ESM (no createRequire / better-sqlite3 / pg) so Wrangler and the
 * Workers scripts API can upload it without Node-native stubs.
 *
 * What this proves today:
 *   - Wrangler / API can bind D1 as env.DB
 *   - /healthz and /readyz answer against that binding
 *
 * Shared Node DB layer (server/database.js bindD1) remains for Cloud Run,
 * local sqlite, and `server/scripts/d1-migrate.js`. Full Express on Workers
 * is still out of scope — see cloudflare/README.md.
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

    if (path === '/' || path === '/cf') {
      return json({
        service: 'influencer',
        mode: 'cloudflare-d1-readiness',
        endpoints: ['/healthz', '/readyz'],
        note: 'Full Express API remains on Cloud Run until Workers compatibility work lands. See cloudflare/README.md.',
      });
    }

    return json({ error: 'not_found', path }, 404);
  },
};
