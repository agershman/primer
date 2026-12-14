import { genId, type getActiveConcepts } from "../../db/queries.js";
import type { ModelSpec } from "../../integrations/llm/types.js";
import { scanAdjacentSources } from "../adjacent-scanner.js";
import { recordTiming, startTiming } from "../timing.js";
import type { RunContext } from "./context.js";
import type { extractFromContext } from "./extract.js";
import { safeStep, summarizeFeedSources, updateProgress } from "./shared.js";

export async function scanForRelatedItems(
  run: RunContext,
  {
    activeConcepts,
    extractionStep,
    adjacentScoringSpec,
  }: {
    activeConcepts: Awaited<ReturnType<typeof getActiveConcepts>>;
    extractionStep: Awaited<ReturnType<typeof extractFromContext>>["extractionStep"];
    adjacentScoringSpec: ModelSpec;
  },
) {
  const { db, userId, briefingId, llm, aboutStatement, focusStatement, errors, env, userSettings } = run;
  const stepStart = Date.now();
  const stepTimingId = await startTiming(db, { briefingId, userId, stepKey: "adjacent", startedAt: stepStart });
  const feedSummary = await summarizeFeedSources(db);
  await updateProgress(
    db,
    briefingId,
    "adjacent",
    `Scanning feeds${feedSummary.suffix} for ${activeConcepts.length} active concepts`,
    [
      `${extractionStep.data.newConceptIds.length} new concepts extracted`,
      `${extractionStep.data.existingConceptIds.length} existing concepts updated`,
    ],
    true,
  );

  // Step 5: Scan adjacent sources
  const conceptSummaries = activeConcepts.map((c) => ({
    id: c.id,
    name: c.canonical_name,
    depth: c.depth_score ?? 0,
  }));

  await updateProgress(
    db,
    briefingId,
    "adjacent",
    `Fetching feeds${feedSummary.suffix}…`,
    [`Scoring relevance against top 25 of ${activeConcepts.length} concepts`],
    true,
  );

  const adjacentStep = await safeStep(
    "adjacent_scan",
    async () => {
      return scanAdjacentSources(
        db,
        userId,
        llm,
        conceptSummaries,
        {
          modelSpec: adjacentScoringSpec,
          aboutStatement,
          focusStatement,
          filterPrompt: userSettings?.filterPrompt ?? null,
          // Per-source overrides keyed by source instance id (e.g.
          // CNCF Blog, Cloudflare Blog) — feeds with an override
          // get scored in their own bucket using that prompt.
          sourceFilterOverrides: userSettings?.sourceFilterOverrides ?? {},
          // Per-user opt-in: skip source instances whose kind the
          // user hasn't enabled. Pass through as-is so the
          // adjacent-scanner gets the same undefined-vs-array
          // semantics the singleton gate uses (undefined = no
          // gate, scan every enabled instance; empty array = the
          // user explicitly opted nothing in). The earlier `?? []`
          // collapsed both "settings weren't loaded" and "user
          // turned everything off" into the same "filter every
          // feed out" branch — the cron path's missing
          // `enabled_source_ids` load (now fixed) used to land
          // here and silently produce zero adjacent candidates.
          enabledSourceIds: userSettings?.enabledSourceIds,
          relevanceThreshold: userSettings?.relevanceThreshold,
          nearMissFloor: userSettings?.nearMissFloor,
        },
        env,
      );
    },
    { relevant: [], nearMisses: [], sourceErrors: [], modelUsed: adjacentScoringSpec.model },
  );
  if (adjacentStep.error) errors.push(adjacentStep.error);
  errors.push(...adjacentStep.data.sourceErrors);

  // Store adjacent sources. Batched into a single D1 round-trip
  // via `db.batch([...])` instead of awaiting one INSERT per row —
  // a typical adjacent scan turns up 10–30 items, and the
  // pre-batch loop spent the whole step on serial round-trip
  // latency. `INSERT OR IGNORE` keeps the dedupe semantics
  // (existing rows on the unique index get silently skipped).
  if (adjacentStep.data.relevant.length > 0) {
    const discoveredInsert = db.prepare(
      `INSERT OR IGNORE INTO discovered_items
         (id, user_id, source_type, url, title, summary, relevance_concepts, relevance_score, discovered_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now', '+30 days'))`,
    );
    const discoveredStatements = adjacentStep.data.relevant.map((item) =>
      discoveredInsert.bind(
        genId("discoveredItem"),
        userId,
        item.source,
        item.url,
        item.title,
        item.summary ?? null,
        JSON.stringify(item.relevanceConcepts),
        item.relevanceScore,
      ),
    );
    await db.batch(discoveredStatements);
  }

  await recordTiming(db, {
    briefingId,
    userId,
    stepKey: "adjacent",
    startedAt: stepStart,
    itemsProcessed: adjacentStep.data.relevant.length + adjacentStep.data.nearMisses.length,
    modelUsed: adjacentScoringSpec.model,
    timingId: stepTimingId ?? undefined,
    metadata: {
      relevant: adjacentStep.data.relevant.length,
      nearMisses: adjacentStep.data.nearMisses.length,
      sourceErrors: adjacentStep.data.sourceErrors.length,
    },
  });

  return { adjacentStep };
}
