# One private Worker

This profile serves the browser app and the API at the same hostname. It uses a new or existing D1 database, the account’s Workers AI binding and a single Cloudflare Access application. It has no Pages deployment. Configuration values belong in the ignored `wrangler.personal.toml`. The checked-in example contains placeholders.

## Provision once

1. Run `bun install --frozen-lockfile` and `bun run wrangler whoami`. Confirm the account and Workers subdomain. Check for existing scripts and databases before choosing names. The example assumes a script named `primer` and a database named `primer-db`.
2. Copy `wrangler.personal.example.toml` to `wrangler.personal.toml`. Use `bun run wrangler d1 create primer-db` only for a new database. Fill in its ID. For an existing install, first inspect its migration history and take a backup. See [the migration guidance](deploying.md) for older, pre-consolidation databases.
3. In Zero Trust, enable the one-time PIN identity provider. Create a self-hosted Access application for the whole `primer.<subdomain>.workers.dev` host. Select the PIN provider and a 24-hour session. Attach one allow policy with a single exact email. Check that no bypass policy or unprotected alternate route exists.
4. Set `CF_ACCESS_TEAM_DOMAIN` to the Access team host without a scheme, `CF_ACCESS_AUD` to that application’s audience and `ALLOWED_EMAILS` to the same one email. Leave development overrides and domain allowlists unset. Use separate resources for staging.
5. Keep `run_worker_first = true` and `preview_urls = false`. The Worker verifies the Access JWT on assets, share requests and API calls. The first authorized API identity becomes the administrator. Treat a change of owner as a data migration.

## Release

Run from the repository root after checking the target account. Review pending SQL before applying it.

```sh
bun run wrangler d1 migrations list primer-db --remote --config wrangler.personal.toml
bun run wrangler d1 migrations apply primer-db --remote --config wrangler.personal.toml
bun run deploy:personal
```

The release command runs the local quality checks and deploys the built assets with the API. Database changes are separate. Record the Worker version and Git commit. For a dry run, build and run `bun run wrangler deploy --dry-run --config wrangler.personal.toml`.

### Enable account connections and daily updates

Apply `0012_reader_sources.sql` before the new Worker runs. After initial deployment, check `bun run wrangler secret list --config wrangler.personal.toml`. Only for a new installation with no existing `READER_VAULT_KEY`, provision a random 32-byte key once.

```sh
openssl rand -base64 32 | bun run wrangler secret put READER_VAULT_KEY --config wrangler.personal.toml
```

Keep this secret across deployments. Replacing it without re-encrypting records makes existing account credentials and daily snapshots unreadable. If lost, disconnect and reconnect each account and re-enable daily updates. Leave the key absent to disable these features. Never commit the key, add it to frontend variables or use a real credential in tests.

## Acceptance and recovery

- Open a private browser window. Test `/`, `/sources`, `/work`, `/api/reader` and `/fieldnotes.webp`. Each should require Access. Verify the application domain, audience, one identity provider and exact-email policy in Zero Trust. Check that preview URLs are disabled.
- Sign in as the owner. Open a collection lesson, change depth, save, complete a review, reload and inspect Saved. Open Your world → Your sources. Add a note and check Following. Verify `/work` and `/admin/sources` land here and `/api/briefing/today` returns 404 after sign-in. Check a benign public question and a separate test passage. Confirm that citations and passage labels differ.
- A repeated 401 after Access login usually warrants checking team domain and audience. A 403 warrants checking email and request origin. A 503 on all paths warrants checking the profile and bindings. A 409 on save means another tab wrote first. Copy unsaved text and reload before editing.
- If a release fails, use Workers deployments to roll back to a known compatible version. Keep Access enabled. A Worker rollback does not undo D1 migrations. Prefer additive changes and verify compatibility before reverting a release. Recover data separately from a verified backup if required.

## Runtime and privacy

The collection and daily selection use no model. Setting `ENABLE_READER_AI = "false"` disables reader research and server file conversion. Text imports stay local until saved. Cloudflare converts supported documents, Gemma reads photos and Whisper transcribes audio. File conversion attempts are limited separately from research. Image and audio inference contribute to the in-app estimate. Generation uses Llama 3.3 70B Fast through Workers AI. The same model reviews drafts in a separate call. A request consumes one of ten daily attempts even when a source check fails. Concurrent jobs can finish after the estimated monthly threshold. This threshold is an application check, not a Cloudflare billing limit. Narration uses Cloudflare audio with browser speech as a fallback. A browser or device may use a network speech service for dictation or playback.

Research stores lessons, their originating questions and selected source material in D1. Removing a note does not erase a copy already included in a lesson. The shelf returns the most recent 500 generated lessons. Time limits on notes affect recommendations only. Avoid importing material you cannot share with the configured services. An audience setting changes the reading experience and provides no account isolation.

Set `crons = ["0 3 * * SUN", "0 10 * * *"]` in the local personal configuration. The weekly job marks stalled notifications. The daily job checks up to eight explicitly selected sources without AI. No provider is enrolled by default. With a test feed, verify opt-in, preview and clearing a snapshot after pausing. When upgrading, check the deployed trigger list after publishing. Review the estimate in Your world → AI usage. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) and [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) are the billing references.
