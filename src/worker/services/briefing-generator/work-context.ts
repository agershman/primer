import type { ModelSpec } from "../../integrations/llm/types.js";
import { type SourceFetchContext, sourceRegistry, type WorkContextItem } from "../../sources/index.js";
import { filterSlackByRelevance } from "../slack-relevance-filter.js";
import { recordTiming, startTiming } from "../timing.js";
import type { RunContext } from "./context.js";
import { safeStep, selectEnabledSingletons, updateProgress } from "./shared.js";

export async function fetchWorkContext(
  run: RunContext,
  {
    userEmail,
    surfaceMap,
    adjacentScoringSpec,
  }: { userEmail: string; surfaceMap: Record<string, unknown>; adjacentScoringSpec: ModelSpec },
) {
  const { db, userId, briefingId, llm, aboutStatement, focusStatement, errors, env, userSettings } = run;
  // Step boundary timestamps for analytics. We record one row per pipeline
  // step (and one per teaching piece) into briefing_timings; aggregations
  // live in /api/analytics/*.
  let stepStart = Date.now();
  let stepTimingId = await startTiming(db, { briefingId, userId, stepKey: "work_context", startedAt: stepStart });
  // Step 1: Fetch active work context via registered source providers
  let workContext: WorkContextItem[] = [];
  const contextDetails: string[] = [];
  await updateProgress(db, briefingId, "work_context", "Fetching work context…");

  // Per-user opt-in gate — disabled sources skip their fetch
  // entirely so we don't burn HTTP budget on data that gets
  // thrown away. The gate logic lives in `selectEnabledSingletons`
  // (see briefing-generator/shared.ts) so it's pinned by a unit
  // test that doesn't need the rest of the pipeline standing up.
  const allSingletons = sourceRegistry.getSingletons(env);
  const singletonProviders = selectEnabledSingletons(allSingletons, userSettings?.enabledSourceIds);
  const enabledIdSet = new Set(singletonProviders.map((p) => p.id));
  const fetchCtx: SourceFetchContext = {
    env,
    db,
    userId,
    userEmail,
    userSettings: userSettings ?? {},
    sourceConfig: surfaceMap,
    llm,
  };

  const sourceResults = await Promise.all(
    singletonProviders.map(async (provider) => {
      const step = await safeStep(provider.id, () => provider.fetch(fetchCtx), { items: [], details: [] });
      return { provider, step };
    }),
  );

  // Per-provider rollups for the pipeline trace. We capture the FULL
  // singleton registry (not just enabled) so the trace can show
  // "this source is configured but the user opted out" alongside
  // "this source ran but had nothing today" and "this source
  // errored". Sample items are titles/urls only (no descriptions)
  // so the JSON stays compact.
  const providerStats: Array<{
    id: string;
    name: string;
    enabled: boolean;
    fetched: boolean;
    itemCount: number;
    errored: boolean;
    sampleItems: Array<{ title: string; url?: string }>;
  }> = [];
  const resultsByProvider = new Map(sourceResults.map((r) => [r.provider.id, r]));
  for (const provider of allSingletons) {
    const enabled = enabledIdSet.has(provider.id);
    const result = resultsByProvider.get(provider.id);
    const items = (result?.step.data.items ?? []) as WorkContextItem[];
    providerStats.push({
      id: provider.id,
      name: provider.name,
      enabled,
      fetched: enabled && !!result,
      itemCount: items.length,
      errored: !!result?.step.error,
      sampleItems: items.slice(0, 5).map((i) => ({ title: i.title, url: i.url })),
    });
  }

  for (const { step } of sourceResults) {
    if (step.error) errors.push(step.error);
    for (const item of step.data.items as WorkContextItem[]) {
      workContext.push(item);
    }
    contextDetails.push(...step.data.details);
  }

  await updateProgress(db, briefingId, "work_context", `Found ${workContext.length} work items`, contextDetails);
  await recordTiming(db, {
    briefingId,
    userId,
    stepKey: "work_context",
    startedAt: stepStart,
    itemsProcessed: workContext.length,
    metadata: { providers: providerStats },
    timingId: stepTimingId ?? undefined,
  });

  // Step 1.5: Slack relevance filter — drop banter / off-topic chatter
  // before it leaks into concept extraction or the work-context bar.
  // Reuses the `adjacentScoring` model (Haiku 4.5 by default) since
  // it's the same "score for relevance" operation, just applied to
  // Slack threads instead of feed items. Bookmarked threads bypass.
  // Fail-open: if scoring errors out, items pass through unchanged.
  const slackInputCount = workContext.filter((i) => i.type === "slack_thread").length;
  if (slackInputCount > 0) {
    stepStart = Date.now();
    stepTimingId = await startTiming(db, { briefingId, userId, stepKey: "slack_filter", startedAt: stepStart });
    await updateProgress(
      db,
      briefingId,
      "slack_filter",
      `Filtering ${slackInputCount} Slack thread${slackInputCount === 1 ? "" : "s"} against your About + Focus…`,
    );
    const filterStep = await safeStep(
      "slack_relevance_filter",
      () =>
        filterSlackByRelevance(llm, db, userId, workContext, {
          modelSpec: adjacentScoringSpec,
          aboutStatement,
          focusStatement,
          filterPrompt: userSettings?.filterPrompt ?? null,
          // RELEVANCE_THRESHOLD is the same number tuned in
          // `BriefingLimits` for adjacent feeds — keeps both
          // relevance gates calibrated against the user's one knob.
          threshold: userSettings?.relevanceThreshold ?? undefined,
        }),
      {
        kept: workContext,
        dropped: [],
        totalSlackCount: slackInputCount,
        keptSlackCount: slackInputCount,
        modelUsed: adjacentScoringSpec.model,
        failedOpen: true,
      },
    );
    if (filterStep.error) errors.push(filterStep.error);
    const filterResult = filterStep.data;
    workContext = filterResult.kept;
    const droppedCount = filterResult.dropped.length;
    const filterDetails = filterResult.dropped.slice(0, 5).map((d) => {
      const trimmed = d.title.length > 60 ? `${d.title.slice(0, 60)}…` : d.title;
      return `✕ ${trimmed} (${d.score.toFixed(2)} — ${d.reason || "off-topic"})`;
    });
    await updateProgress(
      db,
      briefingId,
      "slack_filter",
      droppedCount === 0
        ? filterResult.failedOpen
          ? `Slack scoring unavailable — kept all ${filterResult.keptSlackCount} threads`
          : `All ${filterResult.keptSlackCount} Slack threads passed the relevance bar`
        : `Filtered ${droppedCount} of ${filterResult.totalSlackCount} Slack threads as off-topic; kept ${filterResult.keptSlackCount}`,
      filterDetails,
    );
    await recordTiming(db, {
      briefingId,
      userId,
      stepKey: "slack_filter",
      startedAt: stepStart,
      itemsProcessed: filterResult.totalSlackCount,
      modelUsed: filterResult.modelUsed,
      timingId: stepTimingId ?? undefined,
      metadata: {
        totalSlackCount: filterResult.totalSlackCount,
        keptSlackCount: filterResult.keptSlackCount,
        droppedCount,
        failedOpen: filterResult.failedOpen,
        // Capped at 20 — keeps the metadata blob small while still
        // covering typical days. `sourceType` keeps the shape
        // generic so future relevance gates can reuse this metadata
        // contract under their own step key.
        droppedItems: filterResult.dropped.slice(0, 20).map((d) => ({
          id: d.id,
          sourceType: "slack_thread",
          title: d.title,
          score: d.score,
          reason: d.reason,
        })),
      },
    });
  }
  return { workContext, contextDetails };
}
