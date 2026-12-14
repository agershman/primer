---
title: "Deploying Primer"
subtitle: "Cloudflare Workers + Pages, secrets, D1 migrations, CI/CD"
audiences: [ops]
related:
  - getting-started/setup
  - troubleshooting/common-issues
  - reference/configuration
---

Primer's production architecture is split across two Cloudflare deployables:

- **`primer-api`** — the Hono Worker. Runs all `/api/*` routes, owns the D1 database, holds every secret. Configured by `wrangler.api.toml`.
- **`primer-ui`** — Cloudflare Pages serving the static Vite build. Holds a service binding to `primer-api` so frontend `/api/*` requests reach the Worker without leaving the Cloudflare edge. Configured by `wrangler.toml`.

Cron triggers (05:00 UTC daily briefings, 03:00 UTC Sunday maintenance) live on the `primer-api` Worker.

## One-time setup

### 1. Set worker runtime secrets

These live on the worker forever after the first push — no need to re-set on every deploy.

```bash
bunx wrangler secret put ANTHROPIC_API_KEY --config wrangler.api.toml
bunx wrangler secret put LINEAR_API_KEY --config wrangler.api.toml
bunx wrangler secret put SLACK_TOKEN --config wrangler.api.toml
bunx wrangler secret put INCIDENT_IO_API_KEY --config wrangler.api.toml
bunx wrangler secret put GITHUB_TOKEN --config wrangler.api.toml         # optional
bunx wrangler secret put OPENAI_API_KEY --config wrangler.api.toml       # optional, OpenAI LLM + TTS
bunx wrangler secret put ELEVENLABS_API_KEY --config wrangler.api.toml   # optional, ElevenLabs TTS
```

Required: at least one LLM provider (`ANTHROPIC_API_KEY` or `OPENAI_API_KEY`). Both can be set to mix models per operation.

Optional but strongly recommended: `LINEAR_API_KEY`, `SLACK_TOKEN`, `INCIDENT_IO_API_KEY`. Without work-source tokens, briefings rely entirely on external feeds.

Secrets propagate to all edge locations within seconds — no redeploy needed when you rotate one.

For each credential — what it does, the step-by-step setup in the provider's dashboard, **the exact permissions / scopes Primer needs**, and how to verify — see the per-integration walkthroughs:

- [Credentials overview](/help/credentials/overview) — index of every external service Primer talks to
- [Linear](/help/credentials/linear) · [Slack](/help/credentials/slack) · [GitHub](/help/credentials/github) · [incident.io](/help/credentials/incident-io)
- [Anthropic](/help/credentials/anthropic) · [OpenAI](/help/credentials/openai) · [ElevenLabs](/help/credentials/elevenlabs)

### 2. Check migration history

For a fresh database, verify the D1 target and run `bun run db:migrate:remote`. For existing data, back up the database and audit the schema against migration history before applying changes. The legacy bootstrap uses a different migration chain and refuses to run on the current checkout.

## Manual deployment

GitHub Actions runs checks only. After setting up the D1 and Pages bindings, Access policy, and Worker secrets, use an authenticated Wrangler session on the intended account.

```bash
bun run deploy        # builds + deploys both API + Pages
bun run deploy:api    # API worker only
bun run deploy:ui     # Pages only — runs vite build first
```

Manual deploys do **not** run migrations. If your changes touch the schema, run:

```bash
bun run db:migrate:remote
```

separately.

## Migrations

Schema changes ship as numbered SQL files in top-level `migrations/`. The wrangler migration runner tracks applied migrations in a `d1_migrations` table inside the database itself, so re-running is safe — only pending migrations execute.

```bash
bun run db:status         # what's pending vs applied (local)
bun run db:status:remote  # same, against production D1
bun run db:migrate        # apply pending migrations locally
bun run db:migrate:remote # apply pending migrations to production
bun run db:reset          # wipe local state and re-apply everything (LOCAL ONLY)
```

When adding a new migration, name it `NNNN_description.sql` (e.g. `0003_add_widgets.sql`). Each migration runs in its own transaction.

## Monitoring + cost

- **`/api/health`** probes D1 and checks for at least one configured AI provider. Optional credentials are reported separately. No external API key is tested.
- **`/api/stats`** returns monthly LLM + TTS spend pulled from the unified `usage_events` ledger.
- **Analytics page** (`/analytics`) shows per-step timing, recent-briefing waterfalls, and cost trends — broken out by provider and modality so you can see where the budget is going.
- **Wrangler tail** for live logs:

  ```bash
  bunx wrangler tail --config wrangler.api.toml
  ```

The worker variable `BUDGET_CAP_MONTHLY` seeds a new account with a default of $35. Change the saved limit in Settings. Zero pauses new briefings. Running tasks, chat, audio, and other actions may still incur charges. Compare the usage ledger with provider bills.

## Auth

Primer is designed to sit behind **Cloudflare Access** in production. The worker re-verifies the `CF-Access-JWT-Assertion` header against Cloudflare's JWKS (signature + `iss` + `aud` + `exp`) before reading the email claim — see `src/worker/middleware/auth/cloudflare-access.ts` and [ADR 0006](../../../../dev-docs/adrs/0006-auth-provider-extension-point.md).

Required wrangler vars when running in `cloudflare-access` mode (the default): `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`. Set `ALLOWED_EMAIL_DOMAINS` (or `ALLOWED_EMAILS`) as defense in depth behind the Access policy. The factory fails closed at first request if the required vars are missing, so a misconfigured deploy doesn't silently accept any JWT.

For local dev (`bun run dev`) or non-Cloudflare deployments behind a different auth proxy (oauth2-proxy, Pomerium, Tailscale Serve, nginx + OIDC), set `PRIMER_AUTH_MODE=dev-header` plus `PRIMER_DEV_HEADER_NAME` (the email header your proxy injects). For local dev, put `PRIMER_AUTH_MODE` and `PRIMER_DEV_USER` in `.dev.vars` (gitignored) — never in production wrangler vars.

The first user to authenticate against a fresh deployment is automatically promoted to admin (atomic INSERT-SELECT in `worker/middleware/user-context.ts`). The allowlist runs upstream of that INSERT, so a non-allowlisted attacker on a fresh deploy cannot capture admin. The bootstrap admin sees a one-time welcome dialog explaining what their role enables.

Subsequent users are regular by default. Admins manage roles from **Settings → Users** — each row has a Promote / Demote button; the server enforces last-admin protection (409) so the deployment can never lock itself out via the UI.

If you need to promote a user before the UI is reachable (rare — typically only during initial provisioning), the D1 fallback still works:

```bash
bunx wrangler d1 execute primer-db --config wrangler.api.toml \
  --command="UPDATE users SET is_admin = 1 WHERE email = 'colleague@example.com';"
```

See [Admin Overview](/help/admins/admin-overview) for the full role model.

## Troubleshooting

Common deployment / runtime issues — including stuck briefings, budget-exceeded behavior, missing voice options, and stale concepts — are covered in [Common Issues](/help/troubleshooting/common-issues).
