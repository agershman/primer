-- A reader pause must survive new sessions and changes to the dollar limit.
ALTER TABLE user_settings ADD COLUMN reader_ai_paused INTEGER NOT NULL DEFAULT 0
  CHECK (reader_ai_paused IN (0, 1));

-- Count an uncertain request against the month it started. Existing rows are settled.
ALTER TABLE usage_events ADD COLUMN reader_hold INTEGER NOT NULL DEFAULT 0
  CHECK (reader_hold IN (0, 1));
