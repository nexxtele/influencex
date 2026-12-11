/**
 * D1 adapter + DATABASE_DRIVER=d1 path.
 *
 * Uses better-sqlite3 behind createMockD1FromSqlite so CI does not need
 * wrangler or a real D1 account. Verifies the shared query surface and
 * workspace scoping still hold when the D1 driver is selected.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const TMP_DB = path.join(
  os.tmpdir(),
  `influencex-d1-adapter-${process.pid}-${crypto.randomBytes(4).toString('hex')}.db`
);

process.env.DATABASE_DRIVER = 'd1';
process.env.DATABASE_URL = '';
process.env.SQLITE_DB_PATH = TMP_DB; // unused in d1 mode; keep tests isolated if mis-resolved

const Database = require('better-sqlite3');
const { createMockD1FromSqlite, createD1Helpers, isSelectLike } = require('../db/d1-adapter');
const {
  bindD1,
  query,
  queryOne,
  exec,
  transaction,
  scoped,
  initializeDatabase,
  getDriverKind,
  useD1,
} = require('../database');
const { runPendingMigrations } = require('../migrations');

const sqlite = new Database(TMP_DB);
sqlite.pragma('journal_mode = WAL');
bindD1(createMockD1FromSqlite(sqlite));

before(async () => {
  await initializeDatabase();
  // workspace_id and later columns come from JS migrations — same path as
  // server/scripts/d1-migrate.js.
  await runPendingMigrations({ query, queryOne, exec, usePostgres: false });
});

after(() => {
  try { sqlite.close(); } catch { /* already closed */ }
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(TMP_DB + suffix, { force: true });
  }
});

test('driver resolves to d1 when DATABASE_DRIVER=d1', () => {
  assert.equal(getDriverKind(), 'd1');
  assert.equal(useD1, true);
});

test('isSelectLike classifies reads', () => {
  assert.equal(isSelectLike('SELECT 1'), true);
  assert.equal(isSelectLike('  with x as (select 1) select * from x'), true);
  assert.equal(isSelectLike('INSERT INTO t VALUES (1)'), false);
});

test('query / queryOne / exec round-trip through D1 helpers', async () => {
  const userId = 'user-d1-1';
  const id = 'ws-d1-test';
  await exec(
    `INSERT INTO users (id, email, password_hash, name) VALUES (?, ?, ?, ?)`,
    [userId, 'd1@example.com', 'x', 'D1 User']
  );
  await exec(
    `INSERT INTO workspaces (id, name, owner_user_id) VALUES (?, ?, ?)`,
    [id, 'D1 Workspace', userId]
  );
  const row = await queryOne('SELECT name FROM workspaces WHERE id = ?', [id]);
  assert.equal(row.name, 'D1 Workspace');
  const list = await query('SELECT id FROM workspaces WHERE id = ?', [id]);
  assert.equal(list.rows.length, 1);
  assert.equal(list.rows[0].id, id);
});

test('transaction commits on success and rolls back on failure', async () => {
  const okId = 'camp-d1-ok';
  await transaction(async (tx) => {
    await tx.exec(
      `INSERT INTO campaigns (id, name, workspace_id) VALUES (?, ?, ?)`,
      [okId, 'Ok', 'ws-d1-test']
    );
  });
  assert.ok(await queryOne('SELECT id FROM campaigns WHERE id = ?', [okId]));

  const badId = 'camp-d1-bad';
  await assert.rejects(
    transaction(async (tx) => {
      await tx.exec(
        `INSERT INTO campaigns (id, name, workspace_id) VALUES (?, ?, ?)`,
        [badId, 'Bad', 'ws-d1-test']
      );
      throw new Error('force rollback');
    }),
    /force rollback/
  );
  assert.equal(await queryOne('SELECT id FROM campaigns WHERE id = ?', [badId]), undefined);
});

test('scoped() still enforces workspace_id on business tables', async () => {
  const s = scoped('ws-d1-test');
  await s.exec(
    `INSERT INTO campaigns (id, name, workspace_id) VALUES (?, ?, ?)`,
    ['camp-scoped', 'Scoped', 'ws-d1-test']
  );
  // enforceScope throws synchronously before the async query runs.
  assert.throws(
    () => s.query('SELECT * FROM campaigns WHERE id = ?', ['camp-scoped']),
    /scope-violation|workspace_id/
  );
  const ok = await s.query(
    'SELECT id FROM campaigns WHERE id = ? AND workspace_id = ?',
    ['camp-scoped', 'ws-d1-test']
  );
  assert.equal(ok.rows.length, 1);
});

test('createD1Helpers rejects missing binding', () => {
  assert.throws(() => createD1Helpers(null), /D1 binding missing/);
});
