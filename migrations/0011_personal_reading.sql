-- Personal learning history is separate from connector-derived work briefings.
CREATE TABLE IF NOT EXISTS reading_shelves (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS reading_lessons (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  lesson TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id,id)
);
CREATE TABLE IF NOT EXISTS reading_requests (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  day TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('working','ready','failed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id,id)
);
CREATE INDEX IF NOT EXISTS reading_request_counts ON reading_requests (user_id,day);
