/**
 * Cloudflare D1 adapter — maps a D1Database binding onto the InfluenceX
 * query / queryOne / exec / transaction surface used by server/database.js.
 *
 * D1 uses SQLite semantics and `?` placeholders (same as better-sqlite3),
 * so callers keep writing dialect-compatible SQL. The binding is injected
 * at request/boot time via bindD1() because Workers have no process-global
 * connection string.
 *
 * Interactive transactions: D1 supports BEGIN/COMMIT/ROLLBACK within a
 * single Worker invocation on the same binding. We wrap the callback the
 * same way as the better-sqlite3 path.
 */

function assertD1(db) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error(
      'D1 binding missing or invalid. Call bindD1(env.DB) before querying, ' +
      'or set DATABASE_DRIVER=d1 only inside a Cloudflare Worker / migrate script.'
    );
  }
}

function isSelectLike(sql) {
  const trimmed = sql.trim().toUpperCase();
  return (
    trimmed.startsWith('SELECT') ||
    trimmed.startsWith('WITH') ||
    trimmed.startsWith('EXPLAIN') ||
    trimmed.startsWith('PRAGMA')
  );
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} d1
 */
function createD1Helpers(d1) {
  assertD1(d1);

  async function query(sql, params = []) {
    const stmt = d1.prepare(sql).bind(...params);
    if (isSelectLike(sql)) {
      const result = await stmt.all();
      if (result.error) throw new Error(result.error);
      return { rows: result.results || [], rowCount: (result.results || []).length };
    }
    const result = await stmt.run();
    if (result.error) throw new Error(result.error);
    const changes = result.meta?.changes ?? 0;
    return { rows: [], rowCount: changes };
  }

  async function queryOne(sql, params = []) {
    const result = await d1.prepare(sql).bind(...params).first();
    return result === null ? undefined : result;
  }

  async function exec(sql, params = []) {
    // Multi-statement DDL (schema bootstrap) — D1's exec() runs raw SQL
    // without bound parameters. Prefer prepare/run when params are present.
    if (!params || params.length === 0) {
      if (typeof d1.exec === 'function' && /;\s*\S/.test(sql)) {
        const result = await d1.exec(sql);
        return { rowCount: result?.count ?? 0 };
      }
    }
    const result = await d1.prepare(sql).bind(...(params || [])).run();
    if (result.error) throw new Error(result.error);
    return { rowCount: result.meta?.changes ?? 0 };
  }

  async function transaction(fn) {
    await d1.prepare('BEGIN').run();
    try {
      const txQuery = (sql, params = []) => query(sql, params);
      const txExec = (sql, params = []) => exec(sql, params);
      const txQueryOne = (sql, params = []) => queryOne(sql, params);
      const result = await fn({ query: txQuery, exec: txExec, queryOne: txQueryOne });
      await d1.prepare('COMMIT').run();
      return result;
    } catch (e) {
      try { await d1.prepare('ROLLBACK').run(); } catch { /* already failed */ }
      throw e;
    }
  }

  return { query, queryOne, exec, transaction };
}

/**
 * Minimal in-memory D1 stand-in for unit tests.
 * Implements prepare().bind().all/first/run and exec() against better-sqlite3
 * when available, or a tiny SQL-less stub when only exercise the adapter glue.
 *
 * Prefer createMockD1FromSqlite(db) in tests that need real SQL.
 */
function createMockD1FromSqlite(sqliteDb) {
  if (!sqliteDb || typeof sqliteDb.prepare !== 'function') {
    throw new Error('createMockD1FromSqlite requires a better-sqlite3 Database');
  }

  function wrapStatement(sql) {
    let bound = [];
    const api = {
      bind(...params) {
        bound = params;
        return api;
      },
      async all() {
        const trimmed = sql.trim().toUpperCase();
        if (trimmed.startsWith('SELECT') || trimmed.startsWith('WITH') || trimmed.startsWith('EXPLAIN') || trimmed.startsWith('PRAGMA')) {
          const results = sqliteDb.prepare(sql).all(...bound);
          return { success: true, results, meta: { changes: 0 } };
        }
        const info = sqliteDb.prepare(sql).run(...bound);
        return { success: true, results: [], meta: { changes: info.changes } };
      },
      async first() {
        const row = sqliteDb.prepare(sql).get(...bound);
        return row === undefined ? null : row;
      },
      async run() {
        const info = sqliteDb.prepare(sql).run(...bound);
        return { success: true, meta: { changes: info.changes } };
      },
    };
    return api;
  }

  return {
    prepare(sql) {
      return wrapStatement(sql);
    },
    async exec(sql) {
      sqliteDb.exec(sql);
      return { count: 1 };
    },
    async batch(statements) {
      const out = [];
      for (const s of statements) out.push(await s.run());
      return out;
    },
  };
}

module.exports = {
  createD1Helpers,
  createMockD1FromSqlite,
  assertD1,
  isSelectLike,
};
