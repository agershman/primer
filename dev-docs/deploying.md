# Deploying Primer (Cloudflare hosting)

> For a single private hostname, start with [the personal Worker runbook](personal.md). The rest of this guide covers the separate API and Pages deployment, including its larger CPU configuration.

Primer is a Cloudflare-native deployment — there's no other infrastructure to provision. This document covers what you'll need from Cloudflare, every configurability knob, the auth model, security practices, and a cost estimate with illustrative single-user workloads so you can plan a budget before the first deploy.

For the step-by-step deploy commands themselves, see [Production setup (one-time)](#production-setup-one-time) below or the help doc at [`src/frontend/help/ops/deploying-primer.md`](../src/frontend/help/ops/deploying-primer.md).

## Cloudflare services Primer uses

| Service | What it stores / does | Configured via |
|---------|------------------------|-----------------|
| **Workers** (`primer-api`) | Hono API surface, daily briefing cron, Sunday maintenance cron, every `/api/*` route | `wrangler.api.toml` → `name`, `main`, `compatibility_date`, `[triggers].crons` |
| **Pages** (`primer-ui`) | Static Vite build of the React frontend, served from Cloudflare's edge with a service binding to `primer-api` so `/api/*` requests stay on Cloudflare's network | `wrangler.toml` |
| **D1** (`primer-db`) | SQLite database — users, briefings, teaching pieces, concepts, depth history, notifications, the `usage_events` cost ledger | `wrangler.api.toml` → `[[d1_databases]]`. Schema lives in `migrations/`, applied via `bun run db:migrate:remote`. |
| **Workers AI** (`AI` binding) | Cloudflare-hosted TTS (Deepgram Aura voices + MeloTTS). Optional — only used when the user picks an Aura voice. | `wrangler.api.toml` → `[ai].binding = "AI"` |
| **Cron Triggers** | Two crons — daily briefings at `0 5 * * *` (5 AM UTC every day) and maintenance at `0 3 * * SUN` | `wrangler.api.toml` → `[triggers].crons` |
| **Cloudflare Access** (recommended) | Auth in front of the Worker — Primer reads the `CF-Access-JWT-Assertion` header to identify users | Cloudflare Zero Trust dashboard |

You don't need a domain registered with Cloudflare. The default `*.workers.dev` and `*.pages.dev` URLs work fine for personal / internal deployments. If you have a custom domain, add it via the Workers / Pages routing UI.

## Account requirements

- Plan on **Workers Paid** for the included 300-second CPU configuration. See [Cost estimate](#cost-estimate).
- **`wrangler` CLI** (bundled with Bun via `bunx`). No global install needed.
- Authenticate Wrangler against the intended Cloudflare account. The repository includes checks only. No deployment secrets are needed for CI.

## Configuration surface

Primer is configured at three layers, each with a clear purpose:

### 1. Build-time vars (`wrangler.api.toml [vars]`) — copied locally from the example and shipped on deploy

| Variable | Default | Tune when |
|----------|---------|-----------|
| `BUDGET_CAP_MONTHLY` | `35` | Seeds the per-user limit. Change existing limits in Settings. |
| `RETENTION_DAYS` | `365` | You want to keep more / less briefing history. The Sunday maintenance cron prunes pieces older than this. |
| `NEAR_MISS_RETENTION_DAYS` | `30` | Near-miss item retention is shorter than briefing retention by default — they're scratch data. |
| `RELEVANCE_THRESHOLD` | `0.4` | The score above which a candidate becomes a teaching piece. Same knob is reused by the Slack relevance filter to drop banter. |
| `NEAR_MISS_FLOOR` | `0.25` | Below this score, an item isn't even captured as a near-miss. |
| `PRIMER_AUTH_MODE` | `cloudflare-access` | Selects an `AuthProvider`. `cloudflare-access` (default) verifies Cloudflare Access JWTs against JWKS. `dev-header` reads a trusted upstream-proxy header — for local dev or non-Cloudflare deployments. See ADR 0006. |
| `CF_ACCESS_TEAM_DOMAIN` | (required in `cloudflare-access` mode) | Your Cloudflare Zero Trust team domain (e.g. `<your-team>.cloudflareaccess.com`). Used for the JWKS URL and `iss` claim. |
| `CF_ACCESS_AUD` | (required in `cloudflare-access` mode) | The per-application "Application Audience" tag from the Access app. Pinning this prevents a JWT issued for a different Access app on the same team from being accepted. |
| `ALLOWED_EMAIL_DOMAINS` | (unset) | Comma-separated bare domains permitted to use this deployment. Defense in depth behind the Access policy. |
| `ALLOWED_EMAILS` | (unset) | Comma-separated explicit emails permitted. Either domain match or explicit match passes. |
| `PRIMER_DEV_HEADER_NAME` | `X-Primer-Dev-User` | Override for the trusted-header path (e.g. `X-Forwarded-Email` for oauth2-proxy, `X-Pomerium-Claim-Email` for Pomerium, `Tailscale-User-Login` for Tailscale Serve). Only used in `dev-header` mode. |
| `PRIMER_DEV_USER` | (set in `.dev.vars` only) | Local-dev fallback email when `dev-header` mode is active and no header is set. Production deployments must NOT set this in wrangler vars. |
| `GITHUB_ORG` | (unset) | Your GitHub organization slug, used for org-scoped queries (teams, repos). |

### 2. Runtime secrets (`wrangler secret put …`) — never committed, never in CI logs

| Secret | Required? | Purpose | Walkthrough |
|--------|-----------|---------|-------------|
| `ANTHROPIC_API_KEY` | One LLM key required | Claude family (Haiku / Sonnet / Opus) | [credentials/anthropic.md](../src/frontend/help/credentials/anthropic.md) |
| `OPENAI_API_KEY` | One LLM key required | GPT-5 family + OpenAI TTS voices | [credentials/openai.md](../src/frontend/help/credentials/openai.md) |
| `LINEAR_API_KEY` | Recommended | Linear work-context source | [credentials/linear.md](../src/frontend/help/credentials/linear.md) |
| `SLACK_TOKEN` | Recommended | Slack work-context source | [credentials/slack.md](../src/frontend/help/credentials/slack.md) |
| `GITHUB_TOKEN` | Optional | GitHub work-context source | [credentials/github.md](../src/frontend/help/credentials/github.md) |
| `INCIDENT_IO_API_KEY` | Optional | incident.io work-context source | [credentials/incident-io.md](../src/frontend/help/credentials/incident-io.md) |
| `ELEVENLABS_API_KEY` | Optional | Premium TTS voices | [credentials/elevenlabs.md](../src/frontend/help/credentials/elevenlabs.md) |

Secrets propagate to all edge locations within seconds — rotating one never requires a redeploy. Each per-integration walkthrough specifies the **minimum scopes / permissions** Primer needs (we're a strictly read-only consumer of every external service).

### 3. Per-user runtime settings — stored in D1, edited from the UI

These live in the `user_settings` table and are managed from the Settings modal. Admins see Sources / Intelligence / General panels (deployment-wide config); regular users see only Personalization (their own About / Focus / Relevance filter). See [Roles: Admin vs Regular User](../README.md#roles-admin-vs-regular-user) for the full breakdown.

## Authentication & authorization

Auth is the fourth registry-pattern extension point in Primer (alongside LLM / TTS / source providers — see `dev-docs/architecture.md`). The shape is documented in [ADR 0006](adrs/0006-auth-provider-extension-point.md); adding a new provider is documented in `.cursor/skills/auth-providers/`.

### Authentication — Cloudflare Access (default, recommended)

Production Primer is designed to sit behind **Cloudflare Access**. The Worker re-verifies the `CF-Access-JWT-Assertion` header on every request — checking the signature against Cloudflare's JWKS, the `iss` claim against the configured team domain, the `aud` claim against the configured Application Audience tag, and the `exp` (via [`jose`](https://github.com/panva/jose)). Only after verification does the Worker read the `email` claim as the user identity (see `src/worker/middleware/auth/cloudflare-access.ts`). Cloudflare Access handles SSO with whichever IdP you point it at (Google, Okta, GitHub, generic SAML/OIDC).

Set `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` in `wrangler.api.toml [vars]`. The factory fails closed at first request if either is missing, so a misconfigured deploy doesn't silently accept any JWT.

- **Free up to 50 users** on the Cloudflare Access free plan — adequate for any single-team deployment.
- See [Cloudflare plans](https://www.cloudflare.com/teams-pricing/) for larger deployments.

### Email allowlist (defense in depth)

`ALLOWED_EMAIL_DOMAINS` and `ALLOWED_EMAILS` gate which authenticated users can reach the deployment, independent of the upstream Access policy. Either match passes. The allowlist runs INSIDE every auth provider's `authenticate` call — upstream of the first-user-wins admin bootstrap in `user-context.ts` — so a non-allowlisted caller on a fresh deploy cannot capture admin even if the Access policy is misconfigured. If both vars are unset the allowlist is fully permissive (documented hobbyist mode); production deploys should set at least one.

### Bring your own auth proxy (non-Cloudflare deployments)

A deployer running Primer behind oauth2-proxy, Pomerium, Tailscale Serve, nginx + OIDC, or any other "trusted upstream proxy" pattern can run in `dev-header` mode and configure the header name to whatever their proxy injects:

```toml
PRIMER_AUTH_MODE = "dev-header"
PRIMER_DEV_HEADER_NAME = "X-Forwarded-Email"  # oauth2-proxy
# PRIMER_DEV_HEADER_NAME = "X-Pomerium-Claim-Email"
# PRIMER_DEV_HEADER_NAME = "Tailscale-User-Login"
ALLOWED_EMAIL_DOMAINS = "your-domain.com"
```

The provider trusts whatever email the configured header carries — the security model assumes the upstream proxy strips any client-supplied version of that header before forwarding. Always pair with a non-empty allowlist.

### Local development

`bun run dev` runs the worker with `wrangler dev`, which loads `.dev.vars`. Set:

```
PRIMER_AUTH_MODE=dev-header
PRIMER_DEV_USER=<your-email>
```

`.dev.vars` is `.gitignore`-d, so these never reach production. The vite dev proxy injects `X-Primer-Dev-User` automatically; the env fallback covers `wrangler dev` direct hits without the proxy.

`PRIMER_DEV_USER` is intentionally **not** a production wrangler var. Setting it in `wrangler.api.toml` would let any request that bypasses Cloudflare Access (e.g. via the default `*.workers.dev` URL) auto-authenticate as that email — exactly the footgun this refactor closes.

### Authorization — admin vs regular user

Primer has a deliberately simple two-role model backed by `users.is_admin`:

- **First user** to provision a fresh deployment is automatically promoted to admin (atomic INSERT-SELECT in `worker/middleware/user-context.ts` so two simultaneous first-time signups can't both claim it). The bootstrap admin sees a one-time welcome dialog explaining what their role enables.
- **Subsequent users** are regular by default. Admins promote / demote them from **Settings → Users** — each row has a Promote / Demote button. The server enforces last-admin protection (409 on the only remaining admin) so the deployment can never lock itself out via the UI. The D1 SQL recipe (`UPDATE users SET is_admin = 1 WHERE email = ...`) still works for pre-UI bootstrapping if needed.
- **Server gates** are the security boundary — `PATCH /api/settings` rejects admin-only fields with 403, every `POST/PATCH/DELETE /api/source-instances*` requires admin, `POST /api/piece/:id/regenerate` requires admin, and `GET /api/users` + `PATCH /api/users/:id` (the Users panel's backend) require admin. The frontend hides admin-only UI based on `GET /api/me`'s `isAdmin` flag, but that's a UX hint.

See [`src/frontend/help/admins/admin-overview.md`](../src/frontend/help/admins/admin-overview.md) for the full role model.

## Security practices and assumptions

- **Read-only by design.** Primer never writes to Linear, Slack, GitHub, or incident.io. The credential walkthroughs ask for the minimum scopes required to read what the briefing pipeline consumes — nothing else. If a security review questions a permission, the per-integration doc has the exact endpoint + line of code that needs it.
- **Secrets stay on the worker.** Use Wrangler secrets for runtime credentials. Keep real configs and local variables out of Git.
- **No secret-bearing logs.** Wrangler tail and Workers Logs (20M events/month free on Workers Paid) capture HTTP method, path, status, and duration — no auth headers or request bodies. Audit logs are 7 days on Workers Paid.
- **Budget check.** Each new briefing checks the saved user limit against estimated usage. Set zero to pause. Use provider billing controls for independent limits.
- **Idempotent migrations.** Schema changes ship as numbered SQL files in `migrations/`. The Wrangler runner tracks applied migrations in a `d1_migrations` table inside the database itself, so re-running is safe — only pending migrations execute. New migrations should never edit a previously-shipped file.
- **Audio.** Cloudflare voice responses allow private browser caching for 24 hours. Budget for every synthesis request that reaches a provider.
- **Server gates over UI hides.** Every admin-only mutation is rejected server-side with 403 if a non-admin tries it. The frontend hides admin UI based on `/api/me.isAdmin`, but that's a UX hint — the API enforces the actual boundary.
- **Server-side JWT verification.** The Worker doesn't trust the `Cf-Access-Jwt-Assertion` header just because it's present — it re-verifies signature + `iss` + `aud` + `exp` against Cloudflare's JWKS via `jose.jwtVerify`. Even if a request reaches the Worker via a route that bypassed Access (e.g. the default `*.workers.dev` URL with no policy attached), it can't impersonate a user without also forging a Cloudflare-signed JWT. Recommended: disable the `*.workers.dev` route in production so the Access-protected hostname is the only ingress.
- **Email allowlist as defense in depth.** `ALLOWED_EMAIL_DOMAINS` / `ALLOWED_EMAILS` gate the deployment independent of the Access policy, so a misconfigured Access app (a public IdP attached without a domain rule) doesn't silently let strangers in. The allowlist runs upstream of the first-user-wins admin INSERT, preventing non-allowlisted callers from capturing admin on a fresh deploy.
- **No password store, no session rotation.** Primer delegates SSO + MFA + lifecycle to the upstream auth proxy (Cloudflare Access by default, or any "trusted upstream proxy" you swap in via `PRIMER_AUTH_MODE=dev-header`).

## Cost estimate

Planning estimates in USD for one person, December 2026. These use published rates and the original design's token assumptions. They are not production measurements.

### Hosting

Budget **$5 per month** for [Workers Paid](https://developers.cloudflare.com/workers/platform/pricing/) with the template's 300-second CPU limit. If the account already has Workers Paid and spare capacity, expected incremental hosting is **$0**. A paid domain or zone plan alone does not establish Workers Paid status. The allowance includes 10 million requests and 30 million CPU-ms monthly. Static assets are free. Pages Functions and scheduled invocations consume Workers usage. [D1](https://developers.cloudflare.com/d1/platform/pricing/) includes 25 billion rows read and 50 million written per month plus 5 GB storage. The [Access free tier](https://www.cloudflare.com/zero-trust/products/access/) is sufficient for one person.

### LLM cost per briefing

The original design assumes the following token counts for an active day. This table uses the updated Claude defaults.

| Step | Input | Output | Cost |
| --- | ---: | ---: | ---: |
| Slack relevance filter | 5,000 | 1,000 | $0.0100 |
| Concept extraction | 25,000 | 6,000 | $0.0550 |
| Adjacent feed scoring | 10,000 | 3,000 | $0.0250 |
| Teaching pieces (four) | 20,000 | 12,000 | $0.2400 |
| Continuation classifier | 4,000 | 1,000 | $0.0090 |
| Quiz generation | 2,000 | 500 | $0.0045 |
| Per-briefing total | 66,000 | 23,500 | $0.3435 |

### Four lessons per day for 30 days

Assume 46,000 input and 11,500 output tokens daily across filtering, extraction, adjacent scoring, continuation checks and quiz generation. Allow 20,000 input and 12,000 output tokens in aggregate for four lessons. Count all billable output, including reasoning where relevant. Assume no cache discounts and zero to three billed searches per Claude lesson.

| Models for processing and writing | Daily token cost | Monthly AI | Monthly with new Workers Paid |
| --- | ---: | ---: | ---: |
| GPT-5 nano and GPT-5 mini | $0.0359 | $1.08 | $6.08 |
| GPT-5 nano and Claude Sonnet 4.6 | $0.2469 | $7.41–11.01 | $12.41–16.01 |
| Claude Haiku 4.5 and Sonnet 4.6 | $0.3435 | $10.31–13.91 | $15.31–18.91 |

The default Claude token subtotal is (46,000 × $1 + 11,500 × $5 + 20,000 × $3 + 12,000 × $15) / 1,000,000 per day. Up to 360 successful searches add $3.60. Extra context from results beyond the assumed tokens costs more. The OpenAI adapter does not perform hosted web search. Its lower price buys a different feature set. Mixed use requires both API keys and explicit settings.

For a more active Claude month, add 30 graded answers (2,000 input and 500 output each), 30 chat turns (5,000 and 1,000), and eight deep dives (6,000 and 3,000 with zero to four searches each). That adds about $1.81–2.13, or **$12–16 for AI plus hosting**. Extra focus scoring, repeated generation, failed calls, long threads, more sources and retries can move the bill outside this example. Quiet days can still incur processing costs.

Optional Cloudflare Aura-1 synthesis at 5,500 characters a day uses about 7,500 neurons per day, within the 10,000 free daily neurons if available. With the allowance already consumed, 165,000 characters would add about $2.48. Daily allowances are shared and do not roll over. Other voices have separate prices.

**Multi-user extrapolation.** AI charges scale roughly per active user. Workers and D1 allowances are shared across the account. Recheck the [Access plans](https://www.cloudflare.com/teams-pricing/) for larger teams.

Compare Analytics against each provider's bill after one week. Treat the ledger as an estimate. It cannot recover all usage from interrupted calls and does not reconcile shared Cloudflare allowances.

Rate cards include [Claude and web search](https://platform.claude.com/docs/en/about-claude/pricing), [GPT-5 nano](https://developers.openai.com/api/docs/models/gpt-5-nano), [GPT-5 mini](https://developers.openai.com/api/docs/models/gpt-5-mini) and [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/).

## Production setup (one-time)

Create or identify the D1 database and Pages project. Check the names against both Wrangler configs and the service binding. Supply the real database ID and Cloudflare Access audience and team domain in the local copy of the template. Restrict the Access policy and Worker allowlist to the intended user. Remove placeholder values. Leave development identity overrides out of production.

### 1. Set worker runtime secrets

These live on the worker forever after the first push — they don't need to be re-set on every deploy.

```bash
bunx wrangler secret put ANTHROPIC_API_KEY --config wrangler.api.toml
bunx wrangler secret put LINEAR_API_KEY --config wrangler.api.toml
bunx wrangler secret put SLACK_TOKEN --config wrangler.api.toml
bunx wrangler secret put INCIDENT_IO_API_KEY --config wrangler.api.toml
bunx wrangler secret put GITHUB_TOKEN --config wrangler.api.toml         # optional
bunx wrangler secret put OPENAI_API_KEY --config wrangler.api.toml       # OpenAI LLMs and voices
bunx wrangler secret put ELEVENLABS_API_KEY --config wrangler.api.toml   # optional, for ElevenLabs TTS voices
```

### 2. Check the database before migration

For a fresh D1 database, confirm the account and ID, then use `bun run db:migrate:remote`. For an existing deployment, back up the data and compare `bun run db:status:remote`, the actual schema and the SQL in `migrations/` first. The historical bootstrap script refers to a different chain and refuses to seed this checkout. Rehearse upgrades on a copy.

### 3. Deploy manually

Run `bun run deploy` after checking the target. It deploys the API before the Pages frontend. Verify the Access policy and service binding, sign in with the intended admin account, and confirm the API rejects unauthenticated requests to private data. Check `/api/health`, enable a read-only source with its required identifiers, and run one briefing. Inspect the trace, the saved result after refresh, and actual provider usage. GitHub Actions runs checks only.

## Tail production logs

```bash
bunx wrangler tail --config wrangler.api.toml
```

Primer is designed to sit behind Cloudflare Access for authentication. The worker reads the `CF-Access-JWT-Assertion` header to identify the current user.
