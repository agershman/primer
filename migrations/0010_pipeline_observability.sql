-- Pipeline observability: heartbeat column for alive-signal during generation
ALTER TABLE briefings ADD COLUMN last_heartbeat TEXT;
