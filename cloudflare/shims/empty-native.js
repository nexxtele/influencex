/**
 * Wrangler bundle alias target for Node-only native drivers
 * (better-sqlite3, pg). The D1 Worker never loads these — if something
 * accidentally requires them at runtime, fail loudly instead of shipping
 * a broken native binding into the isolate.
 */
'use strict';

module.exports = new Proxy(function EmptyNative() {}, {
  get(_t, prop) {
    if (prop === '__esModule') return false;
    throw new Error(
      `[cloudflare] native module stub hit for property "${String(prop)}". ` +
      'DATABASE_DRIVER should be "d1" on Workers; better-sqlite3/pg are not available.'
    );
  },
  apply() {
    throw new Error('[cloudflare] native module stub invoked — not available on Workers');
  },
  construct() {
    throw new Error('[cloudflare] native module stub constructed — not available on Workers');
  },
});
