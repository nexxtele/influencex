-- InfluenceX D1 baseline schema (SQLite dialect)
-- Applied via: npx wrangler d1 migrations apply influencex --local|--remote
-- Subsequent additive migrations live in server/migrations.js and are applied
-- by: node server/scripts/d1-migrate.js (same query/exec API as Node).
-- Keep this file in sync with server/database.js SQLITE_SCHEMA.

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT DEFAULT 'member',
    avatar_url TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_login DATETIME
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at DATETIME NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    token_hash TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT UNIQUE,
    owner_user_id TEXT NOT NULL,
    plan TEXT DEFAULT 'starter',
    settings TEXT DEFAULT '{}',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    deleted_at DATETIME,
    FOREIGN KEY (owner_user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS workspace_members (
    workspace_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'editor',
    joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    invited_by TEXT,
    PRIMARY KEY (workspace_id, user_id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_workspaces_owner ON workspaces(owner_user_id);
  CREATE INDEX IF NOT EXISTS idx_workspaces_slug ON workspaces(slug);
  CREATE INDEX IF NOT EXISTS idx_members_user ON workspace_members(user_id);

  CREATE TABLE IF NOT EXISTS campaigns (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    platforms TEXT DEFAULT '[]',
    daily_target INTEGER DEFAULT 10,
    filter_criteria TEXT DEFAULT '{}',
    budget REAL DEFAULT 0,
    budget_spent REAL DEFAULT 0,
    status TEXT DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS kols (
    id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL,
    platform TEXT NOT NULL,
    username TEXT NOT NULL,
    display_name TEXT,
    avatar_url TEXT,
    followers INTEGER DEFAULT 0,
    engagement_rate REAL DEFAULT 0,
    avg_views INTEGER DEFAULT 0,
    category TEXT,
    email TEXT,
    contact_info TEXT DEFAULT '{}',
    profile_url TEXT,
    bio TEXT,
    ai_score REAL DEFAULT 0,
    ai_reason TEXT,
    estimated_cpm REAL DEFAULT 0,
    status TEXT DEFAULT 'pending',
    collected_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (campaign_id) REFERENCES campaigns(id)
  );

  CREATE TABLE IF NOT EXISTS contacts (
    id TEXT PRIMARY KEY,
    kol_id TEXT NOT NULL,
    campaign_id TEXT NOT NULL,
    email_subject TEXT,
    email_body TEXT,
    cooperation_type TEXT DEFAULT 'affiliate',
    price_quote TEXT,
    status TEXT DEFAULT 'draft',
    sent_at DATETIME,
    reply_content TEXT,
    reply_at DATETIME,
    notes TEXT,
    contract_status TEXT DEFAULT 'none',
    contract_url TEXT,
    content_status TEXT DEFAULT 'not_started',
    content_url TEXT,
    content_due_date TEXT,
    payment_amount REAL DEFAULT 0,
    payment_status TEXT DEFAULT 'unpaid',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (kol_id) REFERENCES kols(id),
    FOREIGN KEY (campaign_id) REFERENCES campaigns(id)
  );

  CREATE TABLE IF NOT EXISTS content_data (
    id TEXT PRIMARY KEY,
    kol_name TEXT,
    platform TEXT,
    content_title TEXT,
    content_url TEXT,
    publish_date TEXT,
    views INTEGER DEFAULT 0,
    likes INTEGER DEFAULT 0,
    comments INTEGER DEFAULT 0,
    shares INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS registration_data (
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    registrations INTEGER DEFAULT 0,
    source TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS kol_database (
    id TEXT PRIMARY KEY,
    platform TEXT NOT NULL,
    username TEXT NOT NULL,
    display_name TEXT,
    avatar_url TEXT,
    profile_url TEXT NOT NULL,
    followers INTEGER DEFAULT 0,
    following INTEGER DEFAULT 0,
    engagement_rate REAL DEFAULT 0,
    avg_views INTEGER DEFAULT 0,
    total_videos INTEGER DEFAULT 0,
    category TEXT,
    email TEXT,
    bio TEXT,
    country TEXT,
    language TEXT,
    ai_score REAL DEFAULT 0,
    ai_reason TEXT,
    estimated_cpm REAL DEFAULT 0,
    outreach_email_subject TEXT,
    outreach_email_body TEXT,
    scrape_status TEXT DEFAULT 'pending',
    scrape_error TEXT,
    source_campaign_id TEXT,
    tags TEXT DEFAULT '[]',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS pipeline_jobs (
    id TEXT PRIMARY KEY,
    profile_url TEXT NOT NULL,
    platform TEXT,
    username TEXT,
    kol_database_id TEXT,
    contact_id TEXT,
    campaign_id TEXT,
    stage TEXT DEFAULT 'scrape',
    scrape_result TEXT,
    email_subject TEXT,
    email_body TEXT,
    email_to TEXT,
    email_approved INTEGER DEFAULT 0,
    email_sent_at DATETIME,
    smtp_message_id TEXT,
    reply_detected INTEGER DEFAULT 0,
    reply_content TEXT,
    error TEXT,
    source TEXT DEFAULT 'manual',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS content_scrape_cache (
    id TEXT PRIMARY KEY,
    content_url TEXT UNIQUE NOT NULL,
    platform TEXT,
    title TEXT,
    views INTEGER DEFAULT 0,
    likes INTEGER DEFAULT 0,
    comments INTEGER DEFAULT 0,
    shares INTEGER DEFAULT 0,
    publish_date TEXT,
    scraped_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS dashboard_events (
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    event_type TEXT,
    label TEXT NOT NULL,
    metadata TEXT DEFAULT '{}'
  );

  CREATE TABLE IF NOT EXISTS discovery_jobs (
    id TEXT PRIMARY KEY,
    campaign_id TEXT,
    search_criteria TEXT NOT NULL,
    status TEXT DEFAULT 'running',
    total_found INTEGER DEFAULT 0,
    total_processed INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME
  );

  CREATE TABLE IF NOT EXISTS discovery_results (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL,
    platform TEXT,
    channel_url TEXT,
    channel_name TEXT,
    subscribers INTEGER DEFAULT 0,
    relevance_score REAL DEFAULT 0,
    pipeline_job_id TEXT,
    status TEXT DEFAULT 'found',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS content_daily_stats (
    id TEXT PRIMARY KEY,
    content_url TEXT NOT NULL,
    stat_date TEXT NOT NULL,
    views INTEGER DEFAULT 0,
    likes INTEGER DEFAULT 0,
    comments INTEGER DEFAULT 0,
    shares INTEGER DEFAULT 0,
    source TEXT DEFAULT 'scrape',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(content_url, stat_date)
  );

  CREATE TABLE IF NOT EXISTS email_replies (
    id TEXT PRIMARY KEY,
    contact_id TEXT,
    pipeline_job_id TEXT,
    direction TEXT DEFAULT 'inbound',
    from_email TEXT,
    to_email TEXT,
    subject TEXT,
    body_text TEXT,
    body_html TEXT,
    resend_email_id TEXT,
    in_reply_to TEXT,
    received_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_kols_campaign_id ON kols(campaign_id);
  CREATE INDEX IF NOT EXISTS idx_kols_status ON kols(status);
  CREATE INDEX IF NOT EXISTS idx_contacts_kol_id ON contacts(kol_id);
  CREATE INDEX IF NOT EXISTS idx_contacts_campaign_id ON contacts(campaign_id);
  CREATE INDEX IF NOT EXISTS idx_contacts_status ON contacts(status);
  CREATE INDEX IF NOT EXISTS idx_pipeline_jobs_stage ON pipeline_jobs(stage);
  CREATE INDEX IF NOT EXISTS idx_pipeline_jobs_email_to ON pipeline_jobs(email_to);
  CREATE INDEX IF NOT EXISTS idx_pipeline_jobs_campaign_id ON pipeline_jobs(campaign_id);
  CREATE INDEX IF NOT EXISTS idx_kol_database_platform ON kol_database(platform);
  CREATE INDEX IF NOT EXISTS idx_kol_database_email ON kol_database(email);
  CREATE INDEX IF NOT EXISTS idx_kol_database_scrape_status ON kol_database(scrape_status);
  CREATE INDEX IF NOT EXISTS idx_email_replies_pipeline_job_id ON email_replies(pipeline_job_id);
  CREATE INDEX IF NOT EXISTS idx_email_replies_contact_id ON email_replies(contact_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
  -- idx_sessions_token_hash is created by the 2026-08-09-hash-session-tokens
  -- migration, NOT here: this block also runs against pre-existing databases,
  -- where CREATE TABLE IF NOT EXISTS is a no-op and sessions has no token_hash
  -- column yet — indexing it would abort the boot before migrations can add it.
  CREATE INDEX IF NOT EXISTS idx_content_daily_stats_url ON content_daily_stats(content_url);
  CREATE INDEX IF NOT EXISTS idx_discovery_results_job_id ON discovery_results(job_id);
