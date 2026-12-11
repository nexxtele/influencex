/**
 * Cloudflare Worker entry — D1 readiness smoke surface.
 *
 * What this proves today:
 *   - Wrangler can bind a D1 database as env.DB
 *   - server/database.js bindD1() + query/exec work under nodejs_compat
 *   - /healthz and /readyz answer without bringing up Express
 *
 * What this does NOT do:
 *   - Host the full Express 5 app (native addons, BullMQ, long-lived
 *     schedulers, and many Node APIs still need Cloud Run or Containers)
 *   - Run JS migrations on every request (use `wrangler d1 migrations apply`
 *     + `node server/scripts/d1-migrate.js` offline)
 *
 * Wire-up for a future Express-on-Workers / Containers cutover: call
 * bindD1(env.DB) once per isolate before any route handler touches query().
 */

import { createRequire } from 'node:module';

// Force D1 before requiring the DB layer (wrangler [vars] also documents this,
// but Workers vars live on `env`, not process.env, at module evaluation time).
process.env.DATABASE_DRIVER = process.env.DATABASE_DRIVER || 'd1';

const require = createRequire(import.meta.url);
const {
  bindD1,
  query,
  getDriverKind,
  initializeDatabase,
} = require('../server/database');

let ready = false;
let initError = null;

async function ensureReady(env) {
  if (ready) return;
  if (!env || !env.DB) {
    throw new Error('D1 binding env.DB is missing — check wrangler.toml [[d1_databases]]');
  }
  bindD1(env.DB);
  // Baseline tables: prefer wrangler migrations in prod; initializeDatabase
  // is idempotent (CREATE IF NOT EXISTS) and keeps local `wrangler dev`
  // usable before the first migrations apply.
  await initializeDatabase();
  ready = true;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/health' || path === '/healthz') {
      return json({
        status: 'ok',
        runtime: 'cloudflare-worker',
        driver: 'd1',
        timestamp: new Date().toISOString(),
      });
    }

    if (path === '/readyz') {
      try {
        await ensureReady(env);
        await query('SELECT 1 AS ok');
        return json({
          status: 'ready',
          checks: { database: { ok: true, kind: getDriverKind() } },
        });
      } catch (e) {
        initError = e.message || String(e);
        return json({
          status: 'unready',
          checks: { database: { ok: false, error: initError } },
        }, 503);
      }
    }

    if (path === '/' || path === '/cf') {
      return json({
        service: 'influencex',
        mode: 'cloudflare-d1-readiness',
        endpoints: ['/healthz', '/readyz'],
        note: 'Full Express API remains on Cloud Run until Workers compatibility work lands. See cloudflare/README.md.',
      });
    }

    return json({ error: 'not_found', path }, 404);
  },
};
