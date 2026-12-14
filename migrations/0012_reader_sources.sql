-- Secrets and daily snapshots use distinct authenticated encryption contexts.
CREATE TABLE reader_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service TEXT NOT NULL,
  label TEXT NOT NULL,
  secret TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1))
);
CREATE INDEX reader_accounts_owner ON reader_accounts(user_id);

-- Presence is explicit consent. Removing this row also discards the cached preview.
CREATE TABLE reader_watches (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL,
  generation TEXT NOT NULL,
  checked_at TEXT,
  failed INTEGER NOT NULL DEFAULT 0,
  snapshot TEXT,
  PRIMARY KEY(user_id, source_id)
);
CREATE TABLE reader_imports (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(user_id, day)
);
