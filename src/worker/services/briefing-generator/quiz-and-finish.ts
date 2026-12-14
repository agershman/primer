import { genId } from "../../db/queries.js";
import type { ModelSpec } from "../../integrations/llm/types.js";
import { generateQuiz } from "../quiz-assessor.js";
import { recordTiming, startTiming } from "../timing.js";
import type { RunContext } from "./context.js";
import type { scanForRelatedItems } from "./scan.js";
import type { TeachingTarget } from "./select-targets.js";
import { safeStep, updateProgress } from "./shared.js";

export async function writeQuizAndNearMisses(
  run: RunContext,
  {
    isAdditiveRefresh,
    selected,
    writtenByConcept,
    quizGenerationSpec,
    adjacentStep,
  }: {
    isAdditiveRefresh: boolean;
    selected: TeachingTarget[];
    writtenByConcept: Map<string, string>;
    quizGenerationSpec: ModelSpec;
    adjacentStep: Awaited<ReturnType<typeof scanForRelatedItems>>["adjacentStep"];
  },
) {
  const { db, userId, briefingId, llm, aboutStatement, focusStatement, errors } = run;
  let stepStart = Date.now();
  let stepTimingId = await startTiming(db, { briefingId, userId, stepKey: "quiz", startedAt: stepStart });
  await updateProgress(db, briefingId, "quiz", "Generating calibration quiz...");

  // Step 8: Generate calibration quiz for lowest-depth concept.
  // Skipped on additive refreshes — the briefing already has its
  // calibration quiz from the original generation, which still
  // points at a preserved teaching piece. Layering a second quiz
  // on top would be confusing noise.
  const lowestDepthTarget = isAdditiveRefresh
    ? undefined
    : selected.filter((t) => writtenByConcept.has(t.conceptId)).sort((a, b) => a.depthScore - b.depthScore)[0];

  if (lowestDepthTarget?.conceptId) {
    const quizStep = await safeStep(
      "quiz_generation",
      async () => {
        return generateQuiz(db, userId, llm, lowestDepthTarget.conceptName, lowestDepthTarget.depthScore, {
          modelSpec: quizGenerationSpec,
          aboutStatement,
          focusStatement,
        });
      },
      null,
    );

    if (quizStep.data) {
      const quizId = genId("quiz");
      await db
        .prepare(
          `INSERT INTO calibration_quizzes
           (id, user_id, concept_id, teaching_piece_id, quiz_type, question, context,
            expected_depth_indicators, status, model_used, created_at)
           VALUES (?, ?, ?, ?, 'inline', ?, ?, ?, 'pending', ?, datetime('now'))`,
        )
        .bind(
          quizId,
          userId,
          lowestDepthTarget.conceptId,
          writtenByConcept.get(lowestDepthTarget.conceptId) ?? null,
          quizStep.data.question,
          quizStep.data.context ?? null,
          JSON.stringify(quizStep.data.expectedDepthIndicators ?? {}),
          quizStep.data.modelUsed,
        )
        .run();
    }
    if (quizStep.error) errors.push(quizStep.error);
  }

  // Step 9: Store near misses. Batched into a single D1 round-trip
  // — up to 10 rows per briefing (the slice below caps the count),
  // each previously cost its own serial INSERT. `INSERT OR IGNORE`
  // keeps the dedupe semantics so a retry of the briefing
  // generation flow doesn't double-write.
  const nearMissBatch = adjacentStep.data.nearMisses.slice(0, 10);
  if (nearMissBatch.length > 0) {
    const nearMissInsert = db.prepare(
      `INSERT OR IGNORE INTO near_misses
         (id, user_id, briefing_id, source_type, title, url, source_label, relevance_score, exclusion_reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
    );
    const nearMissStatements = nearMissBatch.map((nm) =>
      nearMissInsert.bind(
        genId("nearMiss"),
        userId,
        briefingId,
        nm.source,
        nm.title,
        nm.url,
        nm.source,
        nm.relevanceScore,
        nm.reason || `Score ${nm.relevanceScore.toFixed(2)} below threshold 0.4`,
      ),
    );
    await db.batch(nearMissStatements);
  }

  await recordTiming(db, {
    briefingId,
    userId,
    stepKey: "quiz",
    startedAt: stepStart,
    itemsProcessed: lowestDepthTarget?.conceptId ? 1 : 0,
    modelUsed: quizGenerationSpec.model,
    timingId: stepTimingId ?? undefined,
  });

  stepStart = Date.now();
  stepTimingId = await startTiming(db, { briefingId, userId, stepKey: "finishing", startedAt: stepStart });
  await updateProgress(db, briefingId, "finishing", "Finishing up...");

  // Greeting + work-context summary used to be generated here via a
  // dedicated chat-tier LLM call. Removed per user direction: the
  // greeting added visual noise to the briefing page and the
  // archive without offering navigation value (the date heading +
  // piece titles are already the "what is this" signal). The DB
  // columns (`greeting`, `work_context_summary`) remain in the
  // schema so existing rows still parse, but new briefings persist
  // them as NULL and the read paths no longer surface them.

  await recordTiming(db, {
    briefingId,
    userId,
    stepKey: "finishing",
    startedAt: stepStart,
    itemsProcessed: null,
    timingId: stepTimingId ?? undefined,
  });
}
