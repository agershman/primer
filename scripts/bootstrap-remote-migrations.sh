#!/usr/bin/env bash
# Legacy utility for the original, pre-consolidation migration chain.
# Never seed tracking rows on a fresh database. Use db:migrate:remote.
# A previously deployed database needs a schema and migration audit first.

set -euo pipefail

cd "$(dirname "$0")/.."

# All migrations that have ALREADY been applied to the remote database. Add
# new files here only AFTER they have been manually applied to remote — for
# new migrations going forward, the wrangler runner handles it automatically.
APPLIED_MIGRATIONS=(
  "0001_initial.sql"
  "0002_chat.sql"
  "0003_model_tracking.sql"
  "0004_cancel_tracking.sql"
  "0005_analytics.sql"
  "0006_source_provenance.sql"
  "0007_bookmarks.sql"
  "0008_github.sql"
  "0009_user_focus_and_concept_suppression.sql"
  "0010_user_about_statement.sql"
  "0011_teaching_piece_due_dates.sql"
  "0012_piece_series.sql"
  "0013_user_timezone.sql"
  "0014_user_ecosystem_sources.sql"
  "0015_notifications.sql"
)

# The modern migrations directory has a different history. Reject any
# mismatch before issuing a remote command, even if the SQL is idempotent.
for migration in "${APPLIED_MIGRATIONS[@]}"; do
  if [[ ! -f "migrations/$migration" ]]; then
    echo "Refusing legacy bootstrap. $migration is absent from this checkout." >&2
    echo "Use db:migrate:remote on a fresh database. Audit existing schemas before upgrading." >&2
    exit 1
  fi
done

# Build the SQL: create the tracking table if it doesn't exist, then insert
# one row per migration above. INSERT OR IGNORE handles re-runs cleanly.
SQL="CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL);"
for migration in "${APPLIED_MIGRATIONS[@]}"; do
  SQL+=" INSERT OR IGNORE INTO d1_migrations (name) VALUES ('${migration}');"
done

echo "==> Bootstrapping d1_migrations tracking on remote primer-db…"
echo "    Marking ${#APPLIED_MIGRATIONS[@]} migrations as already applied."
echo

bunx wrangler d1 execute primer-db \
  --remote \
  --config wrangler.api.toml \
  --command "$SQL"

echo
echo "==> Done. Verifying with: wrangler d1 migrations list…"
echo
bunx wrangler d1 migrations list primer-db --remote --config wrangler.api.toml || true

echo
echo "All marked migrations should appear under 'Already applied'."
echo "Future deploys can now run 'bun run db:migrate:remote' (or wrangler"
echo "d1 migrations apply) — pending migrations will apply automatically."
