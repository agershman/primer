---
name: add-pipeline-step
description: Add or modify a Work briefing stage, including cancellation, persistence, failure handling, progress and timing.
---

# Change a Work briefing stage

Read the [stage map](../../../dev-docs/architecture.md#work-briefing-stages). Trace the call in `src/worker/services/briefing-generator.ts`, then inspect the sibling module that consumes the relevant data. A new reader feature usually belongs under `src/frontend/reader/` or `src/worker/services/reading.ts`.

## Choose the boundary

- Keep the daily claim, budget check, model resolution, refresh detection and final status in the coordinator. Put stage logic in `src/worker/services/briefing-generator/`. Use the existing `RunContext` and pass stage-specific inputs explicitly.
- Bind every user-scoped D1 read and write to the authenticated owner. Preserve earlier pieces on an additive refresh. Check duplicate requests and cancellation before external work.
- Use a stable `stepKey`. Check `STEP_ORDER` in `src/worker/routes/analytics.ts`, labels in `PipelineTrace.tsx` and `BriefingWaterfall.tsx`, and the help text for the relevant operation.

## Follow the existing runtime contracts

See `shared.ts` for progress and retry helpers and `../timing.ts` for timing. Use `extract.ts` as a working example. The following fragment assumes the surrounding stage provides `loadItems` and collects recoverable errors in `run.errors`.

```ts
const { db, userId, briefingId, errors } = run;
const stepKey = "example";
const startedAt = Date.now();
await updateProgress(db, briefingId, stepKey, "Reading items…");
const timingId = await startTiming(db, { briefingId, userId, stepKey, startedAt });
const result = await safeStep(stepKey, loadItems, []);
if (result.error) errors.push(result.error);
await recordTiming(db, {
  briefingId, userId, stepKey, startedAt, timingId: timingId ?? undefined,
  itemsProcessed: result.data.length,
});
return result.data;
```

`updateProgress` checks cancellation. Use `await checkCancelled(db, briefingId)` between batches too. `safeStep` already calls `withRetry` and rethrows `CancelledError`. Only retry operations that tolerate replay. For a mandatory stage, propagate failure to the coordinator. Never turn an uncommitted write into a success.

## Verify behavior

1. Exercise the real local D1 pipeline in `tests/integration/briefing-roundtrip.test.ts` with external calls stubbed. Check empty input, retries and the persisted result.
2. Update the stage-specific source contract or the cross-stage helper in `tests/helpers/source.ts`. Check the timeline detail and the visible progress label.
3. Update the architecture map and relevant help entry. Run `bun run verify` and the relevant browser tests.
