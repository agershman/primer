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

The private deployment is designed to stay on Workers Free. Keep the account on Free and check the active subscription before each release. A plan change for a different app in the same account can affect Primer. The in-app budget does not set Cloudflare billing policy or cap other workloads.

### Background editions and installation

Keep the `[[workflows]]` block and `ENABLE_READER_ART` variable in sync with the example. Wrangler creates the named Workflow with the Worker. Use a distinct workflow name for any second deployment. Keep the existing vault key. Set artwork to false to disable new illustrations independently of text. Check the Workflow binding after rollout. Roll back to the previous Worker version if needed and keep the additive tables.

The protected manifest needs `crossorigin="use-credentials"`. Keep Access on the manifest and icons. After signing in on a mobile browser open **Your world → Install Primer**. Test launch and sharing after a session renewal. Use the browser menu if it does not offer an install event.

## Spending safeguards

- Apply migrations through `0014_reader_editions.sql` before this Worker. Set `BUDGET_CAP_MONTHLY = "20"` for new accounts. The reader enforces a $20 ceiling even for an older settings row with a higher value. Existing lower limits, including zero, take precedence.
- **Your world → AI usage and controls → Pause cloud AI** is the owner’s immediate stop for new calls. It persists independently of the numeric limit. Setting `ENABLE_READER_AI = "false"` and redeploying also disables research, cloud narration and server file conversion. A request admitted before a pause can finish. Check the saved pause state after a deployment. Resuming does not reset usage.
- The personal Worker permits ten starts per UTC day in each category of research, server conversion and narration. This is separate from Cloudflare’s account-wide allowance. A rejected or failed attempt can consume a daily slot. See [budget enforcement](architecture.md#reader-budget) for metering and fallback behavior.
- Use mocked inference for routine tests. Never use the production account for model experiments. Even a direct REST request consumes the same account allowance as the reader and bypasses the app’s usage ledger. Check **Workers AI → Analytics** for account-wide usage when the reader reports an unexpected refusal.
- Verify with `bun run vitest run tests/integration/reader-budget.test.ts` and `bun run test:e2e`. On a private install, verify the current limit in **Your world**. To check a pause, verify that a fresh session can read the collection while a new cloud request is refused. Leave the reader in its intended state.
- Text imports stay local until saved. Cloudflare converts documents, Gemma reads photos, Whisper transcribes recordings, Aura narrates and Llama 3.3 70B Fast writes and reviews lessons. Browser dictation and speech fallback may use a network service chosen by the device.

### Stored material and schedules

Research stores lessons, their originating questions and selected source material in D1. Removing a note does not erase a copy already included in a lesson. The shelf returns the most recent 500 generated lessons. Time limits on notes affect recommendations only. Avoid importing material you cannot share with the configured services. An audience setting changes the reading experience and provides no account isolation.

Set `crons = ["0 3 * * SUN", "0 10 * * *"]` in the local personal configuration. The weekly job marks stalled notifications. The 10:00 UTC job checks up to eight explicitly selected sources without AI. It then checks the owner’s separate Morning lesson preference. Both features default to off. Scheduled research shares the manual quota and model budget. No migration or additional trigger is required for morning lessons on an existing reader deployment with the daily trigger. With a test feed, verify opt-in, preview and clearing a snapshot after pausing. When upgrading, check the deployed trigger list after publishing. Review the estimate in Your world → AI usage. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) and [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) are the billing references.
