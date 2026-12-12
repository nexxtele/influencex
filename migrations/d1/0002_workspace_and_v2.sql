-- Post-baseline schema for Workers/D1 cut: workspace_id on business tables
-- plus tables required by post-login SPA navigation (agents, content, etc.).
-- Idempotent ADD COLUMN / CREATE IF NOT EXISTS style.

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  description TEXT,
  applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Multitenancy columns (SQLite ADD COLUMN is idempotent-enough via try/skip)
ALTER TABLE campaigns ADD COLUMN workspace_id TEXT;
ALTER TABLE kols ADD COLUMN workspace_id TEXT;
ALTER TABLE contacts ADD COLUMN workspace_id TEXT;
ALTER TABLE pipeline_jobs ADD COLUMN workspace_id TEXT;
ALTER TABLE kol_database ADD COLUMN workspace_id TEXT;
ALTER TABLE content_data ADD COLUMN workspace_id TEXT;
ALTER TABLE registration_data ADD COLUMN workspace_id TEXT;
ALTER TABLE content_scrape_cache ADD COLUMN workspace_id TEXT;
ALTER TABLE content_daily_stats ADD COLUMN workspace_id TEXT;
ALTER TABLE dashboard_events ADD COLUMN workspace_id TEXT;
ALTER TABLE discovery_jobs ADD COLUMN workspace_id TEXT;
ALTER TABLE discovery_results ADD COLUMN workspace_id TEXT;
ALTER TABLE email_replies ADD COLUMN workspace_id TEXT;

CREATE INDEX IF NOT EXISTS idx_campaigns_workspace ON campaigns(workspace_id);
CREATE INDEX IF NOT EXISTS idx_kols_workspace ON kols(workspace_id);
CREATE INDEX IF NOT EXISTS idx_contacts_workspace ON contacts(workspace_id);
CREATE INDEX IF NOT EXISTS idx_pipeline_jobs_workspace ON pipeline_jobs(workspace_id);
CREATE INDEX IF NOT EXISTS idx_kol_database_workspace ON kol_database(workspace_id);
CREATE INDEX IF NOT EXISTS idx_discovery_jobs_workspace ON discovery_jobs(workspace_id);

ALTER TABLE contacts ADD COLUMN scheduled_send_at TIMESTAMP;
ALTER TABLE contacts ADD COLUMN follow_up_count INTEGER DEFAULT 0;
ALTER TABLE contacts ADD COLUMN send_error TEXT;
ALTER TABLE contacts ADD COLUMN bounce_reason TEXT;
ALTER TABLE contacts ADD COLUMN delivered_at TIMESTAMP;
ALTER TABLE contacts ADD COLUMN last_opened_at TIMESTAMP;
ALTER TABLE contacts ADD COLUMN first_opened_at TIMESTAMP;
ALTER TABLE contacts ADD COLUMN send_attempts INTEGER DEFAULT 0;
ALTER TABLE contacts ADD COLUMN last_send_attempt_at TIMESTAMP;

ALTER TABLE users ADD COLUMN google_sub TEXT;
ALTER TABLE users ADD COLUMN google_picture TEXT;

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  version TEXT,
  capabilities TEXT DEFAULT '[]',
  input_schema TEXT,
  output_schema TEXT,
  enabled INTEGER DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  agent_id TEXT NOT NULL,
  user_id TEXT,
  input TEXT,
  output TEXT,
  status TEXT DEFAULT 'running',
  error TEXT,
  cost_usd_cents INTEGER DEFAULT 0,
  input_tokens INTEGER DEFAULT 0,
  output_tokens INTEGER DEFAULT 0,
  duration_ms INTEGER,
  started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_agent_runs_workspace ON agent_runs(workspace_id);

CREATE TABLE IF NOT EXISTS content_pieces (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  type TEXT,
  title TEXT,
  body TEXT,
  metadata TEXT DEFAULT '{}',
  status TEXT DEFAULT 'draft',
  created_by_agent_run_id TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_content_pieces_workspace ON content_pieces(workspace_id);

CREATE TABLE IF NOT EXISTS brand_voices (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  style_guide TEXT,
  tone_words TEXT DEFAULT '[]',
  do_examples TEXT DEFAULT '[]',
  dont_examples TEXT DEFAULT '[]',
  is_default INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS conductor_plans (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  goal TEXT NOT NULL,
  plan TEXT NOT NULL,
  status TEXT DEFAULT 'pending_approval',
  created_by TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  approved_at TIMESTAMP,
  completed_at TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_conductor_plans_workspace ON conductor_plans(workspace_id);

CREATE TABLE IF NOT EXISTS prompt_presets (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  prompt TEXT NOT NULL,
  type TEXT NOT NULL,
  agent_id TEXT,
  tags TEXT DEFAULT '[]',
  use_count INTEGER DEFAULT 0,
  created_by TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS email_templates (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  name TEXT NOT NULL,
  subject TEXT,
  body TEXT,
  tags TEXT DEFAULT '[]',
  is_builtin INTEGER DEFAULT 0,
  parent_id TEXT,
  auto_promote INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS inbox_messages (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  platform TEXT,
  external_id TEXT,
  author TEXT,
  body TEXT,
  sentiment TEXT,
  priority TEXT,
  status TEXT DEFAULT 'new',
  occurred_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_inbox_messages_workspace ON inbox_messages(workspace_id);

-- Calendar / Connections scheduled publishes
CREATE TABLE IF NOT EXISTS scheduled_publishes (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  content_piece_id TEXT,
  platforms TEXT NOT NULL,
  content_snapshot TEXT NOT NULL,
  scheduled_at TIMESTAMP NOT NULL,
  status TEXT DEFAULT 'pending',
  result TEXT,
  mode TEXT DEFAULT 'intent',
  attempts INTEGER DEFAULT 0,
  created_by TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_attempt_at TIMESTAMP,
  completed_at TIMESTAMP,
  next_retry_at TIMESTAMP,
  max_attempts INTEGER DEFAULT 3,
  error_message TEXT
);
CREATE INDEX IF NOT EXISTS idx_sched_pub_workspace ON scheduled_publishes(workspace_id);
CREATE INDEX IF NOT EXISTS idx_sched_pub_due ON scheduled_publishes(status, scheduled_at);

CREATE TABLE IF NOT EXISTS platform_connections (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  account_name TEXT,
  account_id TEXT,
  access_token TEXT,
  refresh_token TEXT,
  token_scope TEXT,
  expires_at TIMESTAMP,
  metadata TEXT DEFAULT '{}',
  connected_by TEXT,
  connected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_used_at TIMESTAMP,
  UNIQUE(workspace_id, platform)
);
CREATE INDEX IF NOT EXISTS idx_platform_conn_workspace ON platform_connections(workspace_id);

CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  code_verifier TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
