-- Workflow inputs stay encrypted here. Cloudflare only receives a job key.
CREATE TABLE IF NOT EXISTS reader_jobs (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  request TEXT,
  stage TEXT NOT NULL,
  lesson_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_running_edition ON reader_jobs(user_id) WHERE request IS NOT NULL;

-- Keep binary artwork out of the shelf response. Removing a lesson removes its plate.
CREATE TABLE IF NOT EXISTS reader_plates (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  image BLOB NOT NULL,
  PRIMARY KEY(user_id,id),
  FOREIGN KEY(user_id,id) REFERENCES reading_lessons(user_id,id) ON DELETE CASCADE
);
