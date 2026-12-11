#!/usr/bin/env node
/**
 * Apply server/migrations.js against a D1-compatible binding.
 *
 * Usage (local mock via better-sqlite3 — CI / offline):
 *   DATABASE_DRIVER=d1 node server/scripts/d1-migrate.js --local-file=/tmp/influencex-d1.db
 *
 * Usage (after wrangler has created a local D1 SQLite file):
 *   # Prefer: npx wrangler d1 migrations apply influencex --local
 *   # for the SQL baseline, then this script for JS migrations:
 *   DATABASE_DRIVER=d1 node server/scripts/d1-migrate.js --local-file=.wrangler/state/v3/d1/.../db.sqlite
 *
 * Remote D1: apply the SQL baseline with wrangler, then either:
 *   - run this script inside a one-shot Worker that calls bindD1(env.DB), or
 *   - keep using Cloud Run against Postgres until the Express cutover.
 *
 * Does NOT touch production secrets or run deploy.sh.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { createMockD1FromSqlite } = require('../db/d1-adapter');

function parseArgs(argv) {
  const out = { localFile: null, help: false };
  for (const a of argv) {
    if (a === '--help' || a === '-h') out.help = true;
    else if (a.startsWith('--local-file=')) out.localFile = a.slice('--local-file='.length);
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.localFile) {
    console.log(`Usage:
  DATABASE_DRIVER=d1 node server/scripts/d1-migrate.js --local-file=<sqlite-path>

Applies initializeDatabase() + runPendingMigrations() through the D1 adapter
(backed by better-sqlite3 for local/CI). Workspace scoping is unchanged.`);
    process.exit(args.help ? 0 : 1);
  }

  process.env.DATABASE_DRIVER = 'd1';
  // Ensure we don't accidentally open the default sqlite file via a stale env.
  delete process.env.DATABASE_URL;

  const Database = require('better-sqlite3');
  const abs = path.resolve(args.localFile);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const sqlite = new Database(abs);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('busy_timeout = 5000');

  const {
    bindD1,
    initializeDatabase,
    query,
    queryOne,
    exec,
    getDriverKind,
  } = require('../database');
  const { runPendingMigrations } = require('../migrations');

  bindD1(createMockD1FromSqlite(sqlite));
  console.log(`[d1-migrate] driver=${getDriverKind()} file=${abs}`);

  await initializeDatabase();
  const result = await runPendingMigrations({
    query,
    queryOne,
    exec,
    usePostgres: false,
  });
  console.log(`[d1-migrate] applied=${result.applied} total=${result.total}`);
  sqlite.close();
}

main().catch((e) => {
  console.error('[d1-migrate] failed:', e.message);
  process.exit(1);
});
