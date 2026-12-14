# Primer architecture

The browser chooses the reader or Work in `src/frontend/main.tsx`. Work and its heavier dependencies load on demand. Demo mode stays on the Work fixture path. Both real surfaces use the same Hono API and per-request identity.

## Private reader

`src/worker/personal.ts` handles a single Access-protected hostname. Assets pass through signed identity checks. API requests delegate to `src/worker/index.ts` and its user middleware. Writes require same-origin requests. Incoming shares become editable drafts. See the [private deployment runbook](personal.md).

| Layer | Owns | Avoid |
| --- | --- | --- |
| `shared/reading-schemas.ts` | Zod input boundaries and types for the shelf, requests and generated prose | Provider-specific response formats |
| `shared/reading.ts` and `shared/collection.ts` | Calendar arithmetic, ranking, review intervals and published material | React, database or HTTP dependencies |
| `frontend/reader/` | Views and `useShelf`. A single write queue carries D1 revisions across clicks | Direct network access in components |
| `worker/routes/reading.ts` | Authentication context, body parsing, response codes, notifications and long response lifetime | Model prompts or SQL |
| `worker/services/reading.ts` | Budget, daily claim, evidence selection, writing and review | Any public lookup of private notes |
| `worker/integrations/` | Fixed-host public reference lookup and provider adapters | Model-supplied URLs |
| `worker/db/reading.ts` | Per-user D1 reads, guarded writes and atomic lesson publication | Choosing content or presentation |

### What happens when someone asks a question

1. The browser searches the available lessons. Choosing one consumes no AI quota.
2. For a new lesson the reader explicitly chooses public research or a saved passage. The API validates the audience and reads a selected note only for its owner. A missing note stops the request.
3. The service reserves a request ID for the user and local day before inference. Public requests use topic titles to retrieve reference text. Passage requests skip public lookup entirely.
4. The writer returns structured text. A separate verification call checks support, relevance and suitability. Invalid output or an unknown source index ends the attempt without publishing. Both calls use the same model, which can repeat an error.
5. D1 writes the lesson and ready state together. The response streams whitespace until the final JSON. The notification records the outcome if the browser disconnects. Reopen Trails to see saved results.

### Persistence and failure cases

The `reading_shelves` row stores preferences, notes, saved IDs and recall history. Revision zero permits only an insert. Later writes compare the stored revision. A 409 stops queued writes and leaves the stale view visible so the reader can copy unsaved edits. The shelf has an 800,000-byte limit. `reading_lessons` stores independent generated records and `reading_requests` prevents repeat spending. A timed-out background run may consume an attempt. Work deletions and learning history are separate.

The local edition is selected when Today opens. An unreviewed, relevant lesson wins if available. The reader can skip or manually select a different piece. A return after 21 days tries an unfinished lesson from the last reviewed trail. Reviews start tomorrow for missed answers or in three days for a recalled answer and extend to 60 days.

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
