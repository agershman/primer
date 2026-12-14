# Primer architecture

`src/frontend/main.tsx` mounts one React reader. `reader/navigation.ts` translates old bookmarks. The Vite build checks every emitted JavaScript chunk, including lazy imports. Browser code belongs in `reader/` with two shared dependencies, `utils/api.ts` and `components/DictationButton.tsx`. The local demo uses this same UI with isolated shelf storage. A browser flag cannot enable it in production.

## Private reader

`src/worker/personal.ts` handles a single Access-protected hostname. Assets pass through signed identity checks. The Worker mounts `userContext`, health and reader routes directly. The separate development and compatibility entry point in `src/worker/index.ts` also mounts these routes. Writes require same-origin requests. Incoming shares become editable drafts. See the [private deployment runbook](personal.md).

| Layer | Owns | Avoid |
| --- | --- | --- |
| `shared/reading-schemas.ts` | Zod input boundaries and types for the shelf, requests and generated prose | Provider-specific response formats |
| `shared/reading.ts` and `shared/collection.ts` | Calendar arithmetic, ranking, review intervals and published material | React, database or HTTP dependencies |
| `frontend/reader/` | Views and `useShelf`. A single write queue carries D1 revisions across clicks | Direct network access in components |
| `worker/routes/reading.ts` | Authentication context, body parsing, response codes, notifications and long response lifetime | Model prompts or SQL |
| `worker/routes/reader-sources.ts` | Owner permissions, feed changes, connection toggles and estimated monthly usage | Returning credentials or provider configuration |
| `worker/services/reader-sources.ts` | Publication parsing and bounded previews of configured sources | Model calls and automatic subscription scans |
| `frontend/reader/sources/` | Link suggestions, file preparation, share retrieval and the service directory | Sending on paste or saving without confirmation |
| `worker/services/sources/` | Public page extraction, conversion, authenticated encryption and opted-in daily refresh | Treating excerpts as verified evidence |
| `worker/db/reader-sources.ts` | User-bound account queries, generation checks for watches and atomic import claims | Storing raw access keys or documents |
| `worker/services/reading.ts` | Budget, daily claim, evidence selection, writing and review | Any public lookup of private notes |
| `worker/integrations/` | Fixed-host public reference lookup and provider adapters | Model-supplied URLs |
| `worker/db/reading.ts` | Per-user D1 reads, guarded writes and atomic lesson publication | Choosing content or presentation |

### Bringing in material

1. Opening Following lists publications and services configured on the deployment. Source management is limited to the owner. Public feed URLs must use HTTPS. New accounts have no starter feeds or example teams.
2. **See excerpts** resolves a stored ID. RSS and Atom requests refuse redirects and stop at seven seconds or one million bytes. Configured providers receive a preview context whose model methods throw. At most six excerpts appear. Display only plain text and validated HTTPS links.
3. **Use this passage** opens a draft. A saved note can carry the original title and link. A passage lesson stores the selected text and attribution separately. The source link is outside the model prompt. The source can still be wrong and the lesson labels that uncertainty.
4. `POST /reader/inspect` takes a public HTTPS address only after an explicit click. It checks each redirect, limits downloads and extracts plain text and advertised feed links. Using the passage and following the publication are separate actions.
5. The service worker intercepts multipart shares into a random one-use cache entry. Unclaimed files stop opening after ten minutes and are cleared on the next file share. Text shares travel in the URL fragment. Treat browser history and the signed-in device as private. `POST /reader/import` streams a conversion response and pins accounting with `waitUntil`. No server draft survives a disconnect. Saving a selection uses the existing revision-checked shelf endpoint.
6. `shared/source-catalog.ts` defines instructions and IDs. Add a matching branch to `integrations/reader-accounts.ts` with a fixed origin, minimal scope, no redirects, bounded output and a fixture test. A successful sample read precedes storing the credential. Each AES-GCM envelope authenticates the owner and account or watch generation. Labels and service names are visible in D1. Saved notes and lessons are separate from encrypted credentials.
7. The daily trigger in `personal.ts` runs only for the configured owner and enrolled sources. Each watch stores at most one encrypted excerpt. Removing or pausing deletes the watch. A generation check prevents a late fetch from restoring a removed selection. A failed refresh drops the previous excerpt. The reader hides snapshots older than 36 hours. The weekly notification cleanup remains independent. Source permissions depend on the authenticated account and owner controls. Choosing a reading audience does not change source access or start a watch.

### Today and scheduled generation

`shared/edition.ts` builds choices from enabled sources, unexpired guidance and interests. The UI can request a preview using the same ID-based endpoint as Following. Public research, a saved note ID and an explicitly selected excerpt are separate input paths. The strict schema rejects invalid or mixed passage requests. An excerpt never triggers a fetch of its attribution URL.

After refresh, `services/morning.ts` checks the owner and the optional shelf property `morning`. Absent or `off` means no automatic research. `interests` takes a public topic. `daily` can also take one previously unused watch excerpt checked that UTC day. Saved notes are always excluded. The preference is independent of daily source collection. A scheduled attempt uses `morning-YYYY-MM-DD` as its idempotency key in the same per-user claims table. Interactive research accepts UUIDs only. Rejections end the attempt without a second candidate. The job publishes a lesson without updating the shelf revision. A tab can refresh that result without overwriting unsaved edits.

### Manual runs and cleanup

The owner can call `POST /reader/morning` with a fresh UUID and one explicit mode. This reuses the scheduled selector, research claim, spending checks and streamed notification protocol. The daily mode requests a fresh read of enrolled watches before selection. Manual runs neither change the shelf schedule nor consume the deterministic scheduled ID. All runs count toward the daily attempt limit when research starts.

`POST /reader/lessons/clear` accepts a shelf revision and a nonempty, unique set of generated IDs. It checks ownership and membership before a D1 batch. Each delete checks the same revision as the guarded shelf write. A newer edit blocks all changes. Never implement this as a broad reset or delete the claim and billing ledgers. The client blocks edits during the batch and ignores pending daily responses.

### Outbound requests in Workers

Use `integrations/fixed-fetch.ts` for calls that must never follow redirects, including Wikipedia, feed previews, feed discovery and account APIs. Workers rejects `redirect: "error"` before sending the request. The helper requests manual handling and rejects all 3xx responses. The public link inspector has a separate loop that validates each redirect destination. When mocking fetch, construct a real `Request` in the Workers runtime before returning a fixture. A stub that accepts arbitrary options can hide production failures.

### What happens when someone asks a question

1. The browser searches the available lessons. Choosing one consumes no AI quota.
2. For a manual lesson the reader explicitly chooses a public question, saved passage or selected excerpt. The API validates the audience and reads a selected note only for its owner. A missing note stops the request.
3. The service reserves a request ID for the user and UTC day before inference. Public requests use topic titles to retrieve reference text. Passage requests skip public lookup entirely.
4. The editor proposes a specific angle and validated public titles. Public research takes bounded Wikipedia extracts from identified revisions and can include abstracts from Europe PMC. Private research supplies only the selected passage. The writer structures sections and checks citation indices before writing long-form prose. A separate audit must confirm support, relevance, safety and every referenced ID. Unsupported material stays unpublished. Illustration is optional and happens after text publication.
5. D1 keeps the lesson under its original subject. Older records use `subjectOf` to recover the interest from the original question. For a companion the editor starts from the published article and its follow-up question. Older pieces fall back to the published title. If the title and follow-up share a specific phrase, the writer prioritizes passages containing it. If none match, the full selection remains available. Only section headings from the draft are carried into companion prose. The original evidence numbers stay stable through review. Missing a cited document in the review blocks publication and leaves the parent intact. A companion updates the existing row conditionally. Clearing the parent also deletes the illustration through a foreign key. Reading and reopening an existing companion never start inference.

### Background work and recovery

On the private deployment, `POST /reader/research`, `POST /reader/morning` and `POST /reader/deeper` return a job ID (202). An encrypted envelope in `reader_jobs` holds the request while it runs. The Workflow receives only IDs, checks the owner and reading profile again, then uses the same budget and research service. There is at most one active manual job per user. Automatic retries are disabled. Do not log workflow inputs, provider responses or private passages.

`useEditionJob` lives above the routed screens. It observes `GET /reader/jobs/:id`, keeps the key in session storage and recovers from `GET /reader` on a new device. Staying on the requesting page opens the result. Moving elsewhere adds it to the library and offers a link. A late response must never navigate away from a different page. Status reads are scoped by owner. Completed jobs drop the envelope. The next submission expires stalled jobs after 15 minutes and removes metadata older than two days. Local and split deployments without a workflow binding retain the streamed response.

`shared/learning.ts` separates vocabulary from prior knowledge. Explicit familiarity overrides the recall estimate. Earlier public titles and aggregated recall signals guide the editor. Free-text quiz answers and unrelated private subjects stay out of prompts. Audience is a writing preference shared by the account. Use it for planning, article text, recall, illustrations and the publication check. A young audience at submission or execution keeps child-appropriate language and safety checks even across a stale tab. Keep the same evidence and depth requirements for every audience. Store the requested voice on each new lesson and companion. Older records can omit it.

Keep the library, source permissions, morning consent and usage limits independent of audience. Only explicit browsing, direct links, bookmarks and reviews can open curated material. Never substitute the collection for an empty personal shelf.

### Reader budget

`worker/db/reader-budget.ts` owns admission. Before any cloud inference or server conversion, call `reserveReaderCall`. The deployment switch must be on. One conditional D1 insert checks the current user’s pause, saved amount, $20 ceiling, existing spend, daily estimate and applicable narration count. Calculations use integer microdollars. Existing usage rows and unresolved reservations both count. Do not dispatch work on a refused or failed insert.

- A user’s daily ceiling is 9,000 estimated neurons, converted from microdollars at 11 microdollars per neuron. This is an app estimate shared across reading operations. Other applications and Cloudflare’s own meters can exhaust the account allowance earlier. Each research stage reserves the catalog context cost plus its output allowance. A pause between stages prevents subsequent inference. Research IDs and import attempts have separate atomic daily counters. UTC quota dates come from D1, while lesson dates follow the reader’s timezone.
- Narration charges the entire text at admission and counts one start even when the adapter splits the text. Do not pass a second recording context. The browser can fall back to speech synthesis when cloud narration is unavailable.
- Image input uses the model context ceiling. Audio reserves at least ten minutes, or the file length estimated at 1 kbit/s if longer. This is a conservative estimate because compressed size cannot prove duration. Document extraction holds $0.001 until successful conversion, with embedded image inference disabled.
- Only explicit Workers AI free-allocation refusals (4006 or 3036) release an unspent inference hold. The ledger keeps the stage with a `_quota` suffix, which blocks new reservations through the UTC day. A generic 429, a timeout or malformed model output must never trigger this path. The first refused lesson still counts as an attempt. The next submission is blocked before a workflow or research claim. The marker expires by date, independently of the manual pause.
- `shared/reader-limits.ts` selects the reason for a blocked lesson. The reader, workflow and synchronous paths use the same rules. D1 supplies the UTC reset instant. The UI formats it in local time and refreshes usage after a job, on wake and at rollover. Refresh does not start research.
- A confirmed meter replaces its own hold once. An unknown result, timeout, missing meter or failed write leaves the hold in the original month. A late receipt keeps its original UTC timestamp. A provider reporting more than estimated is recorded in full. The limit controls admissions to the reader, not the provider invoice.

### Persistence and failure cases

The `reading_shelves` row stores preferences, notes, saved IDs and recall history. Revision zero permits only an insert. Later writes compare the stored revision. A 409 stops queued writes and leaves the stale view visible so the reader can copy unsaved edits. The shelf has an 800,000-byte limit. `reading_lessons` stores independent generated records and `reading_requests` prevents repeat spending. A timed-out background run may consume an attempt. Removing a note leaves the saved lesson and its passage intact.

The local edition is selected when Today opens. An unreviewed, relevant lesson wins if available. The reader can skip or manually select a different piece. A return after 21 days tries an unfinished lesson from the last reviewed trail. Reviews start tomorrow for missed answers or in three days for a recalled answer and extend to 60 days.

## Compatibility reference

The rest of this document describes the earlier split deployment, including [historical screens](archive/briefing.md) and the separate briefing backend. The personal Worker excludes that API and its generator. Use the reader map above for product changes.

## Work briefing stages

`src/worker/services/briefing-generator.ts` claims the daily row, resolves the user and models, detects additive refreshes and commits final status. Keep its public function signature stable. Modules under `services/briefing-generator/` each receive a typed `RunContext` and explicit inputs.

| Module | Responsibility |
| --- | --- |
| `work-context.ts` | Enabled sources, context provenance and Slack filtering |
| `extract.ts` | Concept extraction, batching and progress |
| `scan.ts` | Adjacent feed scoring and outcomes |
| `select-targets.ts` | Bookmarks, focus ranking, deduplication and selection limits |
| `write-pieces.ts` | Bounded parallel generation, continuation checks and per-piece writes |
| `quiz-and-finish.ts` | Calibration question, near misses and final timing |
| `shared.ts` | Cancellation, retry, progress, error handling and summaries |

The following diagrams describe the optional Work pipeline in the separate Pages topology. The single Worker uses its own asset binding and shares the API stages.

## High-level shape

```mermaid
flowchart LR
    %% External signals on the left
    subgraph Signals["External signals"]
        Linear[(Linear)]
        Slack[(Slack)]
        IncidentIO[(incident.io)]
        GitHub[(GitHub)]
        Feeds[(RSS / Atom feeds)]
    end

    subgraph Worker["Cloudflare Worker (src/worker/)"]
        direction TB
        Cron["Cron triggers<br/>5 AM UTC daily<br/>3 AM UTC Sunday"]
        Routes["Hono routes<br/>(/api/*)"]
        Pipeline["Briefing pipeline<br/>(services/briefing-generator)"]
        LLMReg["LLM registry<br/>(Anthropic / OpenAI / …)"]
        TTSReg["TTS registry<br/>(Cloudflare AI / OpenAI / ElevenLabs)"]
        SourceReg["Source registry<br/>(Linear / Slack / GitHub / …)"]
    end

    subgraph Storage["Cloudflare storage"]
        D1[(D1 — primer-db)]
        AI[Workers AI binding]
    end

    subgraph Frontend["Frontend (src/frontend/)"]
        UI["React app<br/>(Cloudflare Pages)"]
    end

    Signals --> SourceReg
    Cron --> Pipeline
    Routes --> Pipeline
    Routes --> LLMReg
    Routes --> TTSReg
    Pipeline --> LLMReg
    Pipeline --> TTSReg
    Pipeline --> SourceReg
    Pipeline --> D1
    LLMReg --> D1
    TTSReg --> AI
    Routes --> D1
    UI -- "/api (proxied)" --> Routes
```

## Work briefing flow

This is the load-bearing dataflow — what happens when cron (or a manual `/api/briefing/generate`) runs:

```mermaid
flowchart TB
    Start([Trigger])
    Step1[1. Fetch work context<br/>Linear + Slack + incident.io + GitHub<br/>+ feed instances]
    Step1a[1a. Slack relevance filter<br/>LLM filters chatter, keeps signal]
    Step3[3. Extract concepts<br/>LLM tags work items by concept]
    Step5[5. Scan adjacent sources<br/>Find external articles related to<br/>the user's current work]
    Step6[6. Select targets<br/>Score candidates against focus,<br/>relevance threshold, depth gaps]
    Step7[7. Generate teaching pieces<br/>Per-piece LLM call,<br/>continuation classifier for series]
    Step7a[7a. Continuation classification<br/>NEW vs CONTINUE vs REDUNDANT<br/>vs ADDITIVE per draft]
    Step8[8. Generate calibration quiz<br/>One question per surfaced concept]
    Step9[9. Finalize<br/>Write briefing row, near misses,<br/>weekly stats]
    Done([status='generated'])

    Start --> Step1 --> Step1a --> Step3 --> Step5 --> Step6 --> Step7 --> Step7a --> Step8 --> Step9 --> Done

    Step1 -.cancelled.-> Done
    Step3 -.cancelled.-> Done
    Step5 -.cancelled.-> Done
    Step7 -.partial failure.-> Done
```

Every step writes a `metadata.step` checkpoint to the briefing row before doing real work. That's what powers the **Generation in progress** UI — the frontend polls `/api/briefing/status` every 2s and reads `metadata.step` to render the current pipeline stage.

Cancellation is cooperative: clicking **Cancel** sets `cancel_requested = 1` on the row; each step calls `checkCancelled(briefingId)` at the top of its body and throws `CancelledError` to short-circuit. That's why the dotted "cancelled" arrows above point to the same Done state — the row is finalized either way, just with `status='failed'` and `metadata.reason='cancelled'`.

## The four registries

Primer has four "registry" extension points. New contributors and AI agents adding a feature in one of these areas should pattern-match against the existing entries:

| Registry | File | What it provides | Skill |
|---|---|---|---|
| **LLM adapters** | `src/worker/integrations/llm/dispatcher.ts` | Provider-agnostic `LLMClient` interface used by the pipeline + chat. New providers (OpenAI, Gemini, Mistral) plug in without touching the pipeline. | `.cursor/skills/add-llm-adapter/` |
| **TTS adapters** | `src/worker/integrations/tts/dispatcher.ts` | Same pattern for voice — Cloudflare Workers AI, OpenAI, ElevenLabs all implement `TtsAdapter`. The Voice picker filters by which providers are configured. | `.cursor/skills/add-tts-adapter/` |
| **Source providers** | `src/worker/sources/registry.ts` | Each source (Linear, Slack, GitHub, incident.io, RSS feeds) implements `SourceProvider` with a `fetch` method and a `settingsManifest`. Multi-instance sources (RSS) get one row per instance in the DB. | `.cursor/skills/source-providers/` |
| **Auth providers** | `src/worker/middleware/auth/factory.ts` | `AuthProvider` resolves an authenticated email from the incoming request — `CloudflareAccessProvider` (JWT-verifying) and `DevHeaderProvider` (trusted upstream proxy) ship today. Mode-driven via `PRIMER_AUTH_MODE`. | `.cursor/skills/auth-providers/` |

All four follow the same shape: a registry / factory entry point, an `isAvailable(env)` predicate (so the API only surfaces providers whose secrets are present, where applicable), and lazy construction. Adding a fifth registry-pattern extension point should follow the same template.

## The notification bell + activity indicator

The header has two related but distinct surfaces:

- **Bell** = "needs your attention" — fires for `ready` / `failed` notifications. Numeric red badge for unread counts. Owned by `NotificationBell.tsx`.
- **Activity indicator** = "work in flight, FYI only" — only renders when there's at least one `in_progress` notification. Spinning loader icon, no badge. Owned by `ActivityIndicator.tsx`.

Both share the `useNotifications` hook (single `/api/notifications` poll), so adding the indicator did not double the request rate. The split exists because in-flight work doesn't need the user — conflating it with the bell trained users to ignore the bell.

State machine:

```
in_progress → ready          (success path)
in_progress → failed         (error path / cooperative cancel)
ready/failed → dismissed     (user clicks × in dropdown)
in_progress → failed         (5 min maintenance sweep — stuck rows)
```

See [notifications help doc](../src/frontend/help/reference/notifications.md) for the user-facing contract.

## Auth

The split deployment runs in `cloudflare-access` mode: Cloudflare Access in front of the Pages site authenticates the user, and the worker re-verifies the `Cf-Access-Jwt-Assertion` header against Cloudflare's JWKS (signature + `iss` + `aud` + `exp`) before reading the email claim. An email allowlist (`ALLOWED_EMAIL_DOMAINS` / `ALLOWED_EMAILS`) runs as defense in depth behind the Access policy. See ADR 0006 for the registry shape and `.cursor/skills/auth-providers/` for adding new providers (e.g. for non-Cloudflare deployments behind oauth2-proxy / Pomerium / Tailscale Serve).

The first user to provision a fresh deployment is automatically the admin (atomic check in `worker/middleware/user-context.ts`). Admins can change deployment-wide settings (sources, AI models, voice defaults, budget caps); regular users can only edit personalization (About, Focus, relevance filter). The allowlist check is load-bearing here — it runs inside `provider.authenticate(...)` upstream of the bootstrap INSERT, so a non-allowlisted attacker on a fresh deploy cannot capture admin.

## Where data lives

| Layer | Storage | Notes |
|---|---|---|
| User accounts, settings, notifications, briefings, pieces, concepts, calibration quizzes, usage events | Cloudflare D1 (`primer-db`) | Single-region SQLite. Migrations in `migrations/`. |
| Briefing audio (TTS output) | Streamed direct to client, not persisted | Streamed from `/api/piece/:id/audio` etc. — generated on demand. |
| Source data (Linear issues, Slack messages, …) | Not stored | Re-fetched from upstream APIs on every pipeline run. |
| Cost ledger | `usage_events` table in D1 | Unified across LLM tokens + TTS chars; powers the Analytics page. |

## Where to look for things

When tracing an issue, this is the call-graph order:

1. **Frontend bug?** Start at `src/frontend/pages/<Page>.tsx`. The page uses hooks from `src/frontend/hooks/` for data, components from `src/frontend/components/` for UI.
2. **API behaviour?** Start at `src/worker/routes/<resource>.ts`. The route delegates to a service in `src/worker/services/` for the business logic.
3. **Pipeline behavior** starts in `src/worker/services/briefing-generator.ts`. Use the stage map above to follow the data.
4. **Auth / user context?** `src/worker/middleware/user-context.ts` resolves `c.get("user")`.
5. **Adapter / provider behaviour?** The three registries: `worker/integrations/llm`, `worker/integrations/tts`, `worker/sources/`.

## Related docs

- [`CONTRIBUTING.md`](../CONTRIBUTING.md) — the contributor workflow.
- [`README.md`](../README.md) — installation, deployment, cost estimates.
- [`dev-docs/adrs/`](./adrs/) — architecture decision records for non-obvious choices.
- `.cursor/skills/` — agent-friendly task-specific guides (adding adapters, routes, pipeline steps, sources).
- `src/frontend/help/` — in-app user-facing docs.
