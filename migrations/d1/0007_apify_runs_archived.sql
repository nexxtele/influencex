-- Soft-archive flag for platform-admin Apify runs CRUD.
-- Kept separate from status (pending|running|succeeded|failed|timeout).

ALTER TABLE apify_runs ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_apify_runs_archived ON apify_runs(archived);

INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0007_apify_runs_archived', CURRENT_TIMESTAMP);
