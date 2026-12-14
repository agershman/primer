# Working on Primer

Start with [the architecture map](dev-docs/architecture.md) and run the smallest relevant test before editing. The reader is Primer’s only browser application. Begin at `src/frontend/main.tsx` and work in `src/frontend/reader/`. Retired routes are mapped in `navigation.ts`. Production builds reject code from the old shell, pages, help registry and demo. Keep any feature worth carrying forward inside the reader.

The private Worker mounts the reader and health endpoints directly. `src/worker/index.ts` also serves the compatibility API for split deployments. Older screens, source contracts and help files document that system and remain outside the shipped app. Never route a reader into them. The shared provider registry is still active.

## Find the owner of a change

| Change | Start here | Verify with |
| --- | --- | --- |
| Add a published lesson | `src/shared/collection.ts`, stable ID, artwork index, reliable sources, three depths and a recall answer | `tests/unit/reading.test.ts` |
| Change review dates or recommendations | Pure functions in `src/shared/reading.ts` | Calendar, skipped, expired and reference-only cases |
| Reader UI | `src/frontend/reader/`. Keep the shell thin. Use `useShelf` for queued writes | `tests/e2e/reader.spec.ts` on narrow and wide viewports |
| Personal recommendations and morning lessons | `shared/edition.ts`, `reader/LessonBuilder.tsx`, `worker/services/morning.ts` | `tests/unit/edition.test.ts`, `tests/e2e/today.spec.ts` and both reader integration suites |
| Reader API | `routes/reading.ts` for HTTP, `services/reading.ts` for inference, `db/reading.ts` for scoped SQL, `integrations/wikipedia.ts` for public evidence | `tests/integration/reader.test.ts` |
| Cloud AI limits | `worker/db/reader-budget.ts`, `frontend/reader/Usage.tsx` and [reader budget](dev-docs/architecture.md#reader-budget). Reserve before each provider call. Never send work if a reservation fails | `tests/integration/reader-budget.test.ts` and `tests/e2e/reader-budget.spec.ts` |
| Sources and usage | `reader/Sources.tsx`, `reader/Following.tsx`, `routes/reader-sources.ts`, `services/reader-sources.ts` and `shared/reader-sources.ts` | `tests/integration/reader.test.ts` and `tests/e2e/onboarding-and-toggles.spec.ts` |
| Source capture, services and daily reading | `frontend/reader/sources/`, `shared/source-catalog.ts`, `worker/integrations/reader-accounts.ts`, `worker/services/sources/`, `worker/db/reader-sources.ts` | `tests/integration/reader-sources.test.ts` and `tests/e2e/sources.spec.ts` |
| Compatibility API only | `src/worker/services/briefing-generator.ts` controls order and final state. Edit the stage in its sibling directory | `tests/integration/briefing-roundtrip.test.ts` and stage-specific contracts |
| Deploy or change identity | `src/worker/personal.ts` and [private Worker](dev-docs/personal.md), or [separate Pages and API](dev-docs/deploying.md) | Auth tests, signed-out asset check, intended account and hostname |

## Reader editions

- Keep `src/worker/services/editorial/` focused on planning, evidence, illustrations and workflow dispatch. Additive storage changes belong in numbered migrations. See [background recovery](dev-docs/architecture.md#background-work-and-recovery).
- Exercise `tests/integration/editions.test.ts` and `tests/e2e/editions.spec.ts` for changes to lesson delivery, history, personalized depth or installation. Use mock responses for routine verification. For a provider format change, verify one public subject with an isolated test account and budget. Direct REST probes and remote bindings consume the account’s free daily allowance outside Primer’s guardrails. Keep them off the production account. Never commit live captures.
- A failed source check must stop publication. Never reuse public discovery for a selected passage or send that passage to the illustration model. Reserve costs independently before each model call.

## Before finishing

- Run `bun run verify` from the root. Run `bun run test:e2e` for a UI or route change. The browser tests stub the API. Use `bun run db:reader` and `bun run dev:reader` to exercise real local D1.
- Keep private passages out of public searches. Never widen the Access policy to test a release. Keep deployment IDs, identity values, tokens, personal notes and provider responses out of commits and logs.
- Bind the authenticated user in every private query. Preserve revision checks and idempotency across retries. Create additive numbered migrations. Update the schema, runtime tests, examples and documentation together.
- Use behavior tests for state transitions and failure cases. Keep existing source contracts for wiring. Point each contract to the responsible module and use `readSplitSource` in `tests/helpers/source.ts` when a contract spans several stages.
- Fix any new diagnostic instead of increasing `scripts/lint-baseline.json`. Lower the relevant entry when removing an old warning. No deployment runs automatically.

## Steering map — read these BEFORE starting

### "I'm adding a new …" tasks

| If the user is asking to … | Read this skill first |
|---|---|
| Add a new data source (Linear, Slack, RSS, …) | [`.cursor/skills/source-providers/SKILL.md`](.cursor/skills/source-providers/SKILL.md) |
| Add a new LLM provider (Gemini, Mistral, Cohere, …) | [`.cursor/skills/add-llm-adapter/SKILL.md`](.cursor/skills/add-llm-adapter/SKILL.md) |
| Add a new TTS / voice provider (Azure, Polly, PlayHT, …) | [`.cursor/skills/add-tts-adapter/SKILL.md`](.cursor/skills/add-tts-adapter/SKILL.md) |
| Add a new Hono API route or endpoint | [`.cursor/skills/add-route/SKILL.md`](.cursor/skills/add-route/SKILL.md) |
| Add a new step to the briefing pipeline | [`.cursor/skills/add-pipeline-step/SKILL.md`](.cursor/skills/add-pipeline-step/SKILL.md) |

These skills exist because each of these tasks has a strict pattern that the rest of the codebase relies on. Diverging from the pattern means breaking the registry / dispatcher / waterfall — and almost always means failing tests we can't see in the immediate scope.

### "Why is the codebase shaped this way?" questions

| If the user asks "why …" or "should we change …" | Read this ADR first |
|---|---|
| custom DOM event bus (`primer:open-chat` etc.) instead of context | [ADR 0001](dev-docs/adrs/0001-custom-event-bus.md) |
| so much "source-text contract" testing instead of execution tests | [ADR 0002](dev-docs/adrs/0002-source-text-contract-tests.md) |
| one wide `user_settings` row instead of EAV / many tables | [ADR 0003](dev-docs/adrs/0003-single-user-settings-row.md) |
| `src/shared/types.ts` instead of API codegen / zod everywhere | [ADR 0004](dev-docs/adrs/0004-shared-types-module.md) |
| `POST /briefing/generate` does both streaming AND `waitUntil` | [ADR 0005](dev-docs/adrs/0005-streaming-plus-waituntil.md) |

If the user is asking to **undo** one of these patterns, read the ADR first and surface the trade-offs they accept by changing it. Do not silently change a pattern documented in an ADR — propose the change, link the ADR, and ask the user to confirm.

### Architectural orientation

If you're new to the codebase or your task spans multiple files, read [`dev-docs/architecture.md`](dev-docs/architecture.md) for the system shape — the briefing pipeline diagram, the three-registry pattern, where data lives.

For tracked refactors that aren't done yet (if you're asked "can we clean up X"), check [`dev-docs/cleanup-roadmap.md`](dev-docs/cleanup-roadmap.md) — it has effort estimates and "where to start" guidance for the deferred items.

## Critical conventions (do not violate these silently)

These are not stylistic preferences — they are contract-level rules with CI checks behind them. Breaking them fails tests immediately:

### Frontend

- **Use `apiGet` / `apiPost` / `apiPatch` / `apiDelete` from `src/frontend/utils/api.ts`. NEVER call `fetch("/api/...")` directly.** The helpers attach `X-Client-Timezone` (read by the worker's user-context middleware) and apply uniform 503 retry semantics. Pinned by [`tests/unit/api-helper-usage.test.ts`](tests/unit/api-helper-usage.test.ts) — bypass and CI fails. The two allowed exceptions (`utils/api.ts` itself and `useChat.ts` for SSE) are listed there.

- Use the design tokens in `reader/base.css` and `reader/reader.css`. Scope view rules to `.edition` and avoid raw Tailwind palette classes. Keep UI state inside React and persistent state in `useShelf`. Run the Vite production build to check the import boundary.
- A publication or connection preview requires an explicit request or an opted-in daily watch. Test pause, disconnect and late responses. Keep provider keys encrypted and out of browser responses. Pass plain text to a draft and let the reader choose what to keep. Preview and refresh must never call AI. Only use a selected passage on explicit creation or a fresh watch excerpt with separate morning consent. Never fetch arbitrary links from notes or prefill workplace-specific defaults.

### Backend

- **Long-running routes (≥ 10s) MUST follow the streaming + `ctx.waitUntil` pattern** documented in [ADR 0005](dev-docs/adrs/0005-streaming-plus-waituntil.md). The user navigating away mid-run cannot kill the work. The user-visible source of truth for "is it done" is a notification row (kind `<resource>_<verb>`), not the HTTP response.

- **Admin-gated routes use `requireAdmin` middleware** from `src/worker/middleware/require-admin.ts`. Settings that affect deployment-wide configuration (sources, AI model picks, voice defaults, budget caps) are admin-only. Personalization (About, Focus, relevance filter) is per-user.

- **Provider/adapter/registry is the load-bearing pattern** for cross-cutting extension points: LLM adapters, TTS adapters, source providers. New extension points should follow the same shape (`_REGISTRATIONS` array + `isAvailable(env)` predicate + lazy build). See [`dev-docs/architecture.md`](dev-docs/architecture.md) → "The three registries".

### Tests

- **Use behavior tests for the reader. Keep source contracts for compatibility wiring** — see [ADR 0002](dev-docs/adrs/0002-source-text-contract-tests.md). When you add a new pattern (a contract surface, a registered hook, a documented invariant), pin it with a regex test that fails when someone forgets to follow the pattern. The bug-narrative comment at the top of each test is required, not optional — it tells future readers what the test exists to prevent.

- **Run `bun run vitest run` after every meaningful change.** Most regressions surface there before manual testing.

## When you're stuck or unsure

1. **Search the existing pattern first.** Most "how do I do X" questions in this codebase have an answer that already exists somewhere. Pattern-match against the closest neighbour before improvising.
2. **If you have to improvise, document why.** A 3-line comment explaining the trade-off saves the next reader an hour.
3. **If you're proposing to undo a pattern documented in an ADR, surface the ADR.** Don't silently undo it.
