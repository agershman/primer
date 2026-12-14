import type { ModelSpec } from "../../integrations/llm/types.js";
import type { WorkContextItem } from "../../sources/index.js";
import { singletonSourceKey } from "../../types.js";
import { extractConcepts } from "../concept-extractor.js";
import { recordTiming, startTiming } from "../timing.js";
import type { RunContext } from "./context.js";
import { safeStep, updateProgress } from "./shared.js";

export async function extractFromContext(
  run: RunContext,
  {
    workContext,
    contextDetails,
    conceptExtractionSpec,
  }: { workContext: WorkContextItem[]; contextDetails: string[]; conceptExtractionSpec: ModelSpec },
) {
  const { db, userId, briefingId, llm, aboutStatement, focusStatement, errors, focusVersionId, userSettings } = run;
  const linearCount = workContext.filter((i) => i.type === "linear_issue").length;
  const slackCount = workContext.filter((i) => i.type === "slack_thread").length;
  const incCount = workContext.filter((i) => i.type === "incident").length;

  const batchSize = 15;
  const estimatedBatches = Math.max(1, Math.ceil(workContext.length / batchSize));
  const stepStart = Date.now();
  const stepTimingId = await startTiming(db, { briefingId, userId, stepKey: "concepts", startedAt: stepStart });
  await updateProgress(
    db,
    briefingId,
    "concepts",
    `Analyzing ${workContext.length} items in ${estimatedBatches} parallel ${estimatedBatches === 1 ? "batch" : "batches"} — ${linearCount} issues, ${slackCount} threads, ${incCount} incidents`,
    contextDetails,
    true,
  );

  // Step 3: Extract concepts (batched in parallel)
  const extractionProgressDetails: string[] = [];
  const extractionStep = await safeStep(
    "concept_extraction",
    async () => {
      return extractConcepts(db, userId, llm, workContext, {
        modelSpec: conceptExtractionSpec,
        focusStatement,
        focusVersionId,
        aboutStatement,
        filterPrompt: userSettings?.filterPrompt ?? null,
        // Per-source overrides (Settings → Personalization →
        // Relevance filter → Per-source overrides). Items from
        // a source with an entry here are extracted using that
        // override prompt instead of the global filter.
        sourceFilterOverrides: userSettings?.sourceFilterOverrides ?? {},
        onProgress: async (p) => {
          extractionProgressDetails.length = 0;
          extractionProgressDetails.push(
            `Batch ${p.completedBatches}/${p.totalBatches} complete — ${p.conceptsFoundSoFar} concepts found`,
          );
          await updateProgress(
            db,
            briefingId,
            "concepts",
            `Analyzing ${workContext.length} items (batch ${p.completedBatches}/${p.totalBatches})`,
            extractionProgressDetails,
            p.completedBatches < p.totalBatches,
          );
        },
      });
    },
    { newConceptIds: [], existingConceptIds: [], usage: { inputTokens: 0, outputTokens: 0 } },
  );
  if (extractionStep.error) errors.push(extractionStep.error);
  if (extractionStep.data.failedBatches) errors.push("concept_extraction");

  // Reconstruct the per-filter bucket layout the extractor used so
  // the trace can show "items from <source> were extracted under
  // the <override / global> filter". The extractor uses the same
  // logic at concept-extractor.ts:283-296; we don't have the
  // post-extraction concept count per bucket (extractor returns a
  // single rollup) but the routing is the most useful signal.
  const conceptBucketMap = new Map<string, { filterLabel: string; sourceTypes: Set<string>; itemCount: number }>();
  {
    const overrides = userSettings?.sourceFilterOverrides ?? {};
    const globalFilter = userSettings?.filterPrompt ?? null;
    for (const item of workContext) {
      const sourceKey = singletonSourceKey(item.type);
      const override = sourceKey ? overrides[sourceKey] : undefined;
      const filterText = override ?? globalFilter ?? null;
      const filterLabel = override ? `override:${sourceKey}` : globalFilter ? "global" : "none";
      const key = `${filterLabel}::${filterText ?? ""}`;
      let bucket = conceptBucketMap.get(key);
      if (!bucket) {
        bucket = { filterLabel, sourceTypes: new Set(), itemCount: 0 };
        conceptBucketMap.set(key, bucket);
      }
      bucket.sourceTypes.add(item.type);
      bucket.itemCount++;
    }
  }
  const conceptBuckets = [...conceptBucketMap.values()].map((b) => ({
    filterLabel: b.filterLabel,
    sourceTypes: [...b.sourceTypes],
    itemCount: b.itemCount,
  }));

  await recordTiming(db, {
    briefingId,
    userId,
    stepKey: "concepts",
    startedAt: stepStart,
    itemsProcessed: extractionStep.data.newConceptIds.length + extractionStep.data.existingConceptIds.length,
    modelUsed: conceptExtractionSpec.model,
    timingId: stepTimingId ?? undefined,
    metadata: {
      workContextItems: workContext.length,
      newConceptIds: extractionStep.data.newConceptIds.length,
      existingConceptIds: extractionStep.data.existingConceptIds.length,
      tokensInput: extractionStep.data.usage.inputTokens,
      tokensOutput: extractionStep.data.usage.outputTokens,
      buckets: conceptBuckets,
    },
  });

  return { extractionStep };
}
