/**
 * Own the daily claim, model choices and final status here. The sibling
 * briefing-generator/ modules own each stage and pass typed results forward.
 * updateProgress checks cancellation. Long loops also check between batches.
 * See .cursor/skills/add-pipeline-step/SKILL.md before adding a stage.
 * See dev-docs/architecture.md for failure semantics and stage boundaries.
 */
import { resolveModel } from "../config/models.js";
import { genId, getActiveConcepts, getAllConcepts, isBudgetExceeded } from "../db/queries.js";
import { llmClient } from "../integrations/llm/dispatcher.js";
import type { Env, UserSettings } from "../types.js";
import { userToday } from "../util/time.js";
import { extractFromContext } from "./briefing-generator/extract.js";
import { writeQuizAndNearMisses } from "./briefing-generator/quiz-and-finish.js";
import { scanForRelatedItems } from "./briefing-generator/scan.js";
import { selectTargets } from "./briefing-generator/select-targets.js";
import {
  type BriefingResult,
  CancelledError,
  classifyNoContentReason,
  summarizeWorkContextSources,
} from "./briefing-generator/shared.js";
import { fetchWorkContext } from "./briefing-generator/work-context.js";
import { writePieces } from "./briefing-generator/write-pieces.js";
import { runDecayJob } from "./depth-manager.js";

// Keep the stable entry point for existing callers.
export { CancelledError, summarizeFeedSources } from "./briefing-generator/shared.js";

export async function generateDailyBriefing(
  db: D1Database,
  userId: string,
  env: Env,
  existingBriefingId?: string,
  userSettings?: UserSettings,
  // The IANA timezone to stamp the briefing's calendar day in. Only
  // consulted on the cron path (no `existingBriefingId`); the manual
  // /briefing/generate route inserts the row beforehand with the
  // correct date already, so the value is ignored there. Cron passes
  // the user's persisted `timezone` so the briefing's date matches
  // their wall clock — UTC fallback is the right default for the
  // bootstrap case where a brand-new user has never reported a TZ.
  timezone: string = "UTC",
): Promise<BriefingResult> {
  const errors: string[] = [];
  const today = userToday(timezone);
  const briefingId = existingBriefingId || genId("briefing");

  // Resolve the user's active focus AND about versions up front. Focus is
  // stamped on the briefing row + on every concept created during this run so
  // analytics can attribute outputs back to the focus statement that produced
  // them. About is persona context (style/voice/depth) — fed into prompts but
  // not stamped on rows since it doesn't change topic selection.
  const personaRow = await db
    .prepare(
      `SELECT u.email AS email,
              u.current_focus_version_id AS focus_version_id,
              fv.statement AS focus_statement,
              u.current_about_version_id AS about_version_id,
              av.statement AS about_statement
       FROM users u
       LEFT JOIN focus_statement_versions fv ON fv.id = u.current_focus_version_id
       LEFT JOIN about_statement_versions av ON av.id = u.current_about_version_id
       WHERE u.id = ?`,
    )
    .bind(userId)
    .first<{
      email: string | null;
      focus_version_id: string | null;
      focus_statement: string | null;
      about_version_id: string | null;
      about_statement: string | null;
    }>();
  const userEmail = personaRow?.email ?? "";
  const focusVersionId = personaRow?.focus_version_id ?? null;
  const focusStatement = personaRow?.focus_statement ?? null;
  const aboutStatement = personaRow?.about_statement ?? null;

  // A retry of the scheduled event (or an earlier manual run) must
  // never REPLACE today's row. D1 cascades that delete to every piece.
  if (!existingBriefingId) {
    const claim = await db
      .prepare(
        `INSERT INTO briefings (id, user_id, briefing_date, generated_at, status, metadata, focus_version_id, created_at, updated_at)
       VALUES (?, ?, ?, datetime('now'), 'generating', ?, ?, datetime('now'), datetime('now'))
       ON CONFLICT(user_id, briefing_date) DO NOTHING`,
      )
      .bind(
        briefingId,
        userId,
        today,
        JSON.stringify({ step: "starting", stepLabel: "Starting generation..." }),
        focusVersionId,
      )
      .run();
    if (!claim.meta.changes) {
      const prior = await db
        .prepare("SELECT id FROM briefings WHERE user_id = ? AND briefing_date = ?")
        .bind(userId, today)
        .first<{ id: string }>();
      return { briefingId: prior?.id ?? briefingId, status: "skipped", pieceCount: 0, errors: [] };
    }
  }

  try {
    // The env value seeds a new user's setting. Zero is a valid limit.
    const budgetCap = userSettings?.budgetCapMonthly ?? parseFloat(env.BUDGET_CAP_MONTHLY || "35");
    const blocked = (await isBudgetExceeded(db, userId, budgetCap))
      ? { reason: "monthly_budget_exceeded", stepLabel: "Monthly budget cap exceeded" }
      : !env.ANTHROPIC_API_KEY && !env.OPENAI_API_KEY && !(env.AI && env.ENABLE_READER_AI === "true")
        ? { reason: "missing_provider", stepLabel: "Configure an Anthropic or OpenAI API key before generating." }
        : null;
    if (blocked) {
      await db
        .prepare(`UPDATE briefings SET status = 'failed', metadata = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(JSON.stringify({ step: "failed", ...blocked }), briefingId)
        .run();
      return { briefingId, status: "failed", reason: blocked.reason, pieceCount: 0, errors: [blocked.stepLabel] };
    }
    if (existingBriefingId) {
      await db
        .prepare("UPDATE briefings SET focus_version_id = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(focusVersionId, briefingId)
        .run();
    }

    const llm = llmClient(env);
    const surfaceMap = (userSettings?.signalSurfaceMap ?? {}) as Record<string, unknown>;

    const conceptExtractionSpec = resolveModel(surfaceMap, "conceptExtraction", env);
    const adjacentScoringSpec = resolveModel(surfaceMap, "adjacentScoring", env);
    const teachingPieceSpec = resolveModel(surfaceMap, "teachingPiece", env);
    const quizGenerationSpec = resolveModel(surfaceMap, "quizGeneration", env);
    const continuationSpec = resolveModel(surfaceMap, "continuationClassifier", env);
    const focusScoringSpec = resolveModel(surfaceMap, "focusScoring", env);
    // Persisted on the briefing row for analytics. Stored as a flat
    // operation-to-model map for compatibility with older briefings.
    const modelsUsed: Record<string, string> = {
      conceptExtraction: conceptExtractionSpec.model,
      adjacentScoring: adjacentScoringSpec.model,
      teachingPiece: teachingPieceSpec.model,
      quizGeneration: quizGenerationSpec.model,
      continuationClassifier: continuationSpec.model,
      focusScoring: focusScoringSpec.model,
    };

    const run = {
      db,
      userId,
      briefingId,
      llm,
      aboutStatement,
      focusStatement,
      errors,
      env,
      userSettings,
      focusVersionId,
    };
    const { workContext, contextDetails } = await fetchWorkContext(run, { userEmail, surfaceMap, adjacentScoringSpec });
    const { extractionStep } = await extractFromContext(run, { workContext, contextDetails, conceptExtractionSpec });
    // Step 4: Read concept graph
    const allConcepts = await getAllConcepts(db, userId);
    const activeConcepts = await getActiveConcepts(db, userId);

    // Refresh detection: if the briefing already has teaching pieces,
    // we're refreshing in ADDITIVE mode — preserve existing pieces and
    // append new ones shaped by the current focus, instead of writing
    // a full fresh set. The lifecycle handler resets the briefing's
    // status from done/failed back to generating; pieces survive that
    // transition and signal additivity here.
    const existingPiecesRows = await db
      .prepare(`SELECT id, position, concepts FROM teaching_pieces WHERE briefing_id = ? AND user_id = ?`)
      .bind(briefingId, userId)
      .all<{ id: string; position: number; concepts: string }>();
    const existingPieces = existingPiecesRows.results ?? [];
    const isAdditiveRefresh = existingPieces.length > 0;
    const existingPieceConceptIds = new Set<string>();
    let maxExistingPosition = -1;
    for (const row of existingPieces) {
      if (row.position > maxExistingPosition) maxExistingPosition = row.position;
      try {
        const ids = JSON.parse(row.concepts) as string[];
        for (const id of ids) existingPieceConceptIds.add(id);
      } catch {
        // Tolerate a malformed concepts blob — it just means we won't
        // dedupe against this row's concept ids. Worst case the refresh
        // re-teaches a concept; it won't crash generation.
      }
    }

    // Run decay
    await runDecayJob(db, userId);

    const { adjacentStep } = await scanForRelatedItems(run, { activeConcepts, extractionStep, adjacentScoringSpec });
    const { selected, candidates } = await selectTargets(run, {
      workContext,
      activeConcepts,
      allConcepts,
      existingPieceConceptIds,
      isAdditiveRefresh,
      adjacentStep,
      focusScoringSpec,
    });
    const { position, writtenByConcept } = await writePieces(run, {
      selected,
      maxExistingPosition,
      teachingPieceSpec,
      continuationSpec,
    });
    await writeQuizAndNearMisses(run, {
      isAdditiveRefresh,
      selected,
      writtenByConcept,
      quizGenerationSpec,
      adjacentStep,
    });
    // Finalize briefing.
    //
    // A briefing can finalize with zero teaching pieces in three
    // distinct ways; we tag the row with a structured `reason` so the
    // read endpoint and UI can show an explicit "why is this empty"
    // message instead of a silently-blank page (the original
    // missing-briefing bug):
    //   - no_candidates:    nothing surfaced from work + feeds + decay
    //   - all_pieces_failed: candidates existed but every LLM call errored
    //   - partial:           some pieces persisted but errors occurred
    // When pieces > 0 and no errors, no reason is set.
    const addedPieces = position - (maxExistingPosition + 1);
    const totalPieces = existingPieces.length + addedPieces;
    const status = errors.length === 0 ? "generated" : addedPieces > 0 ? "partial" : "failed";
    const noContentReason =
      status === "failed" && selected.length === 0
        ? "source_error"
        : classifyNoContentReason({
            totalPieces: addedPieces,
            selectedCount: selected.length,
            errorCount: errors.length,
          });

    await db
      .prepare(
        `UPDATE briefings SET status = ?, greeting = NULL, work_context_summary = NULL,
       work_context_sources = ?, metadata = ?, models_used = ?, updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`,
      )
      .bind(
        status,
        JSON.stringify(summarizeWorkContextSources(workContext)),
        JSON.stringify({
          conceptsExtracted: extractionStep.data.newConceptIds.length,
          existingConceptsReferenced: extractionStep.data.existingConceptIds.length,
          adjacentItemsScored: adjacentStep.data.relevant.length + adjacentStep.data.nearMisses.length,
          errors,
          totalPieces,
          addedPieces,
          candidateCount: candidates.length,
          selectedCount: selected.length,
          ...(noContentReason ? { reason: noContentReason } : {}),
        }),
        JSON.stringify(modelsUsed),
        briefingId,
        userId,
      )
      .run();

    return {
      briefingId,
      status,
      pieceCount: totalPieces,
      addedPieces,
      reason: noContentReason ?? undefined,
      errors,
    };
  } catch (err) {
    if (err instanceof CancelledError) {
      console.log(`[briefing] Generation cancelled for ${briefingId}`);
      await db
        .prepare(`UPDATE briefings SET status = 'failed', metadata = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(JSON.stringify({ step: "cancelled", stepLabel: "Generation cancelled", reason: "cancelled" }), briefingId)
        .run();
      return { briefingId, status: "failed" as const, reason: "cancelled", pieceCount: 0, errors: ["cancelled"] };
    }
    // Scheduled invocations have no HTTP handler to finalize a fatal error.
    if (!existingBriefingId) {
      await db
        .prepare(`UPDATE briefings SET status = 'failed', metadata = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(
          JSON.stringify({ step: "failed", reason: "generation_error", stepLabel: "Scheduled generation failed" }),
          briefingId,
        )
        .run();
    }
    throw err;
  }
}
