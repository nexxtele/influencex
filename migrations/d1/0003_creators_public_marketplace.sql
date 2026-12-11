-- Creator Marketplace catalog (cross-workspace, public-profile fields ONLY).
-- No email / contact_info / campaign linkage. See server/marketplace.js.

CREATE TABLE IF NOT EXISTS creators_public (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  username TEXT NOT NULL,
  display_name TEXT,
  avatar_url TEXT,
  profile_url TEXT,
  followers INTEGER DEFAULT 0,
  engagement_rate REAL DEFAULT 0,
  category TEXT,
  source TEXT NOT NULL DEFAULT 'public_profile',
  contributed_by_workspace_id TEXT,
  contributed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  is_sample INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_creators_public_identity ON creators_public(platform, username);
CREATE INDEX IF NOT EXISTS idx_creators_public_platform ON creators_public(platform);
CREATE INDEX IF NOT EXISTS idx_creators_public_followers ON creators_public(followers);
CREATE INDEX IF NOT EXISTS idx_creators_public_category ON creators_public(category);

-- Sample rows (is_sample=1) so /marketplace is demonstrable before contribute.
INSERT OR IGNORE INTO creators_public
  (id, platform, username, display_name, avatar_url, profile_url, followers, engagement_rate, category, source, contributed_by_workspace_id, is_sample)
VALUES
  ('sample-youtube-sample-creator-a', 'youtube', 'sample-creator-a', 'Sample Creator A', 'https://example.com/avatars/sample-creator-a.png', 'https://example.com/youtube/sample-creator-a', 128000, 4.2, 'gaming', 'sample', NULL, 1),
  ('sample-youtube-sample-creator-b', 'youtube', 'sample-creator-b', 'Sample Creator B', 'https://example.com/avatars/sample-creator-b.png', 'https://example.com/youtube/sample-creator-b', 46000, 6.1, 'tech', 'sample', NULL, 1),
  ('sample-tiktok-sample-creator-c', 'tiktok', 'sample-creator-c', 'Sample Creator C', 'https://example.com/avatars/sample-creator-c.png', 'https://example.com/tiktok/sample-creator-c', 512000, 8.4, 'beauty', 'sample', NULL, 1),
  ('sample-tiktok-sample-creator-d', 'tiktok', 'sample-creator-d', 'Sample Creator D', 'https://example.com/avatars/sample-creator-d.png', 'https://example.com/tiktok/sample-creator-d', 9800, 11.3, 'food', 'sample', NULL, 1),
  ('sample-instagram-sample-creator-e', 'instagram', 'sample-creator-e', 'Sample Creator E', 'https://example.com/avatars/sample-creator-e.png', 'https://example.com/instagram/sample-creator-e', 74000, 3.7, 'fitness', 'sample', NULL, 1),
  ('sample-instagram-sample-creator-f', 'instagram', 'sample-creator-f', 'Sample Creator F', 'https://example.com/avatars/sample-creator-f.png', 'https://example.com/instagram/sample-creator-f', 21000, 5.5, 'travel', 'sample', NULL, 1);

INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0003_creators_public_marketplace', CURRENT_TIMESTAMP);
