-- Apify actor invocation log for platform-admin ops page (#/apify-runs).
-- Matches server/migrations.js 2026-04-27-apify-runs. Live Apify API stays off Workers;
-- list/reap read and update this table only.

CREATE TABLE IF NOT EXISTS apify_runs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  actor_id TEXT NOT NULL,
  run_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  cost_usd REAL DEFAULT 0,
  duration_ms INTEGER,
  input_payload TEXT,
  result_summary TEXT,
  error_message TEXT,
  started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  finished_at TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_apify_runs_workspace ON apify_runs(workspace_id);
CREATE INDEX IF NOT EXISTS idx_apify_runs_status ON apify_runs(status);
CREATE INDEX IF NOT EXISTS idx_apify_runs_actor ON apify_runs(actor_id);
CREATE INDEX IF NOT EXISTS idx_apify_runs_started ON apify_runs(started_at);

-- Demo seed for Workers SPA smoke (platform admin list across workspaces).
INSERT OR IGNORE INTO apify_runs
  (id, workspace_id, actor_id, run_id, status, cost_usd, duration_ms, error_message, started_at, finished_at)
VALUES
  (
    'apify_run_demo_ok_1',
    'b2222222-2222-4222-8222-222222222222',
    'apify/instagram-comment-scraper',
    'run_demo_ok_1',
    'succeeded',
    0.012,
    4200,
    NULL,
    datetime('now', '-2 hours'),
    datetime('now', '-2 hours', '+4 seconds')
  ),
  (
    'apify_run_demo_fail_1',
    'b2222222-2222-4222-8222-222222222222',
    'clockworks/tiktok-scraper',
    'run_demo_fail_1',
    'failed',
    0,
    1800,
    'Actor failed: sample rate limit (Workers seed)',
    datetime('now', '-90 minutes'),
    datetime('now', '-90 minutes', '+2 seconds')
  ),
  (
    'apify_run_demo_stuck_1',
    'b2222222-2222-4222-8222-222222222222',
    'apify/youtube-scraper',
    'run_demo_stuck_1',
    'running',
    0,
    NULL,
    NULL,
    datetime('now', '-3 hours'),
    NULL
  ),
  (
    'apify_run_demo_other_ws',
    'c3333333-3333-4333-8333-333333333333',
    'apify/google-search-scraper',
    'run_demo_other_ws',
    'succeeded',
    0.008,
    3100,
    NULL,
    datetime('now', '-30 minutes'),
    datetime('now', '-30 minutes', '+3 seconds')
  );

INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0006_apify_runs', CURRENT_TIMESTAMP);
