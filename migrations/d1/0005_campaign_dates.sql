-- Campaign schedule fields for Workers SPA create/edit (name, brief, dates, budget).
-- brief maps to existing description column in API responses.

ALTER TABLE campaigns ADD COLUMN start_date TEXT;
ALTER TABLE campaigns ADD COLUMN end_date TEXT;

INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0005_campaign_dates', CURRENT_TIMESTAMP);
