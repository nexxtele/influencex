-- Community Inbox: expand inbox_messages to Express Community Agent shape.
-- Table was empty on Workers D1 (slim stub from 0002); recreate with full columns.

DROP TABLE IF EXISTS inbox_messages;

CREATE TABLE inbox_messages (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  kind TEXT NOT NULL,
  external_id TEXT,
  thread_id TEXT,
  parent_id TEXT,
  author_handle TEXT,
  author_name TEXT,
  author_avatar_url TEXT,
  text TEXT,
  url TEXT,
  sentiment TEXT,
  priority TEXT DEFAULT 'normal',
  status TEXT DEFAULT 'open',
  assignee_user_id TEXT,
  draft_reply TEXT,
  replied_at TIMESTAMP,
  occurred_at TIMESTAMP,
  fetched_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  raw TEXT,
  tags TEXT DEFAULT '[]'
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_inbox_messages_ext ON inbox_messages(workspace_id, platform, external_id);
CREATE INDEX IF NOT EXISTS idx_inbox_messages_ws_status ON inbox_messages(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_inbox_messages_occurred ON inbox_messages(workspace_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_inbox_messages_workspace ON inbox_messages(workspace_id);

-- Demo seed for Workers SPA smoke (demo workspace). Safe public-looking sample text only.
INSERT OR IGNORE INTO inbox_messages
  (id, workspace_id, platform, kind, external_id, author_handle, author_name, text, url, sentiment, priority, status, occurred_at, tags)
VALUES
  (
    'inbox_demo_ig_1',
    'b2222222-2222-4222-8222-222222222222',
    'instagram',
    'comment',
    'demo-ig-1',
    '@sample.fan',
    'Sample Fan',
    'Love this launch — when do you ship to the UK?',
    'https://example.com/instagram/p/demo1',
    'positive',
    'normal',
    'open',
    CURRENT_TIMESTAMP,
    '[]'
  ),
  (
    'inbox_demo_x_1',
    'b2222222-2222-4222-8222-222222222222',
    'twitter',
    'mention',
    'demo-x-1',
    '@sample.critic',
    'Sample Critic',
    'Curious how this compares to last quarter''s campaign results.',
    'https://example.com/x/status/demo1',
    'neutral',
    'normal',
    'open',
    CURRENT_TIMESTAMP,
    '[]'
  ),
  (
    'inbox_demo_tt_1',
    'b2222222-2222-4222-8222-222222222222',
    'tiktok',
    'comment',
    'demo-tt-1',
    '@sample.buyer',
    'Sample Buyer',
    'DM''d you about a collab — following up here.',
    'https://example.com/tiktok/@demo/video/1',
    'positive',
    'urgent',
    'open',
    CURRENT_TIMESTAMP,
    '[]'
  );

INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0004_inbox_messages_community', CURRENT_TIMESTAMP);
