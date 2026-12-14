import { genId } from "../../db/queries.js";
import type { ModelSpec } from "../../integrations/llm/types.js";
import { type ClassificationResult, classifyDraft, findCandidatePredecessors } from "../continuation-classifier.js";
import { generateTeachingPiece } from "../teaching-generator.js";
import { recordTiming, startTiming } from "../timing.js";
import type { RunContext } from "./context.js";
import type { TeachingTarget } from "./select-targets.js";
import { checkCancelled, safeStep, updateProgress } from "./shared.js";

export async function writePieces(
  run: RunContext,
  {
    selected,
    maxExistingPosition,
    teachingPieceSpec,
    continuationSpec,
  }: {
    selected: TeachingTarget[];
    maxExistingPosition: number;
    teachingPieceSpec: ModelSpec;
    continuationSpec: ModelSpec;
  },
) {
  const { db, userId, briefingId, llm, aboutStatement, focusStatement, errors, focusVersionId } = run;
  const stepStart = Date.now();

  const stepTimingId = await startTiming(db, {
    briefingId,
    userId,
    stepKey: "generating_pieces",
    startedAt: stepStart,
  });
  await updateProgress(db, briefingId, "generating_pieces", `Writing ${selected.length} teaching pieces…`);

  // Step 7: Generate teaching pieces (2 at a time for speed). On an
  // additive refresh, new pieces append after the highest existing
  // position so preserved pieces keep their order and new ones
  // appear at the end.
  let position = maxExistingPosition + 1;
  const writtenByConcept = new Map<string, string>();
  const pieceDetails: string[] = [];
  // Drafts the continuation classifier flagged as REDUNDANT — surfaced
  // to the briefing header as a "no new movement" chip so the user
  // knows the topic was considered (rather than silently dropped).
  // Each entry points at the predecessor piece so the chip can deep
  // link back to it.
  const redundantDrafts: Array<{
    predecessor_id: string;
    predecessor_title: string;
    predecessor_briefing_date: string;
    predecessor_series_id: string | null;
    predecessor_part_number: number | null;
    reason: string;
  }> = [];
  for (let ti = 0; ti < selected.length; ti += 2) {
    const batch = selected.slice(ti, ti + 2);
    const batchStart = ti + 1;
    const batchEnd = Math.min(ti + 2, selected.length);
    // "pieces 3 and 4 of 4" reads as plain English; the previous
    // "pieces 3–4 of 4" was ambiguous (range vs. fraction vs.
    // typo). Singular form drops the conjunction entirely on the
    // tail-end singleton ("piece 5 of 5").
    const range = batchStart === batchEnd ? `piece ${batchStart}` : `pieces ${batchStart} and ${batchEnd}`;
    await updateProgress(
      db,
      briefingId,
      "generating_pieces",
      `Writing ${range} of ${selected.length}: ${batch.map((t) => t.conceptName).join(", ")}`,
      pieceDetails,
      true,
    );

    await checkCancelled(db, briefingId);

    const batchResults = await Promise.all(
      batch.map(async (target) => {
        const pieceStartedAt = Date.now();
        const pieceStep = await safeStep(
          `teaching:${target.conceptName}`,
          async () => {
            return generateTeachingPiece(db, userId, llm, target, {
              modelSpec: teachingPieceSpec,
              aboutStatement,
              focusStatement,
              sourceContext: target.sourceContext,
            });
          },
          null,
        );
        return { target, pieceStep, pieceStartedAt };
      }),
    );

    // Writing is done for this batch; the inner loop now runs the
    // continuation classifier and optional rewrite.
    await updateProgress(
      db,
      briefingId,
      "generating_pieces",
      `Reviewing ${range} of ${selected.length}: ${batch.map((t) => t.conceptName).join(", ")}`,
      pieceDetails,
      true,
    );

    for (const { target, pieceStep, pieceStartedAt } of batchResults) {
      // Pin the writer's wall-clock finish before the classifier
      // runs so the per-piece duration in the trace stays scoped
      // to the writer alone (the classifier gets its own
      // accounting). The recordTiming call moves below so we can
      // fold in the classifier verdict; passing `finishedAt`
      // explicitly preserves the original duration.
      const writerFinishedAt = Date.now();

      if (pieceStep.error) {
        errors.push(pieceStep.error);
        pieceDetails.push(`✗ ${target.conceptName} — failed`);
        await recordTiming(db, {
          briefingId,
          userId,
          stepKey: "teaching_piece",
          startedAt: pieceStartedAt,
          finishedAt: writerFinishedAt,
          itemsProcessed: 0,
          modelUsed: teachingPieceSpec.model,
          metadata: {
            conceptName: target.conceptName,
            pieceType: null,
            targetDepth: target.depthScore,
            ok: false,
          },
        });
      } else if (pieceStep.data) {
        let piece = pieceStep.data;
        const conceptIds = target.conceptId ? [target.conceptId] : [];

        // Continuation gate: see if this draft is actually a follow-up
        // to a recent piece (or a near-duplicate). The classifier needs
        // both concept IDs and the source list to recall candidates,
        // and the draft body to make the additive-vs-redundant call.
        let classification: ClassificationResult | null = null;
        try {
          const candidates = await findCandidatePredecessors(db, userId, {
            title: piece.title,
            content: piece.content,
            conceptIds,
            conceptName: target.conceptName,
            sources: (target.sourceContext ?? []).map((s) => ({
              type: s.type,
              id: s.id,
              title: s.title,
              url: s.url,
              summary: s.summary,
            })),
          });
          if (candidates.length > 0) {
            classification = await classifyDraft(
              db,
              userId,
              llm,
              {
                title: piece.title,
                content: piece.content,
                conceptIds,
                conceptName: target.conceptName,
                sources: (target.sourceContext ?? []).map((s) => ({
                  type: s.type,
                  id: s.id,
                  title: s.title,
                  url: s.url,
                  summary: s.summary,
                })),
              },
              candidates,
              { modelSpec: continuationSpec },
            );
          }
        } catch (err) {
          // Fail-open: any classifier failure means we treat the draft
          // as NOVEL and persist normally. The pipeline must not lose a
          // piece because the continuation gate had a bad day.
          console.warn("[continuation-classifier] step failed; treating as NOVEL:", err);
        }

        // Record per-piece timing now that we know the classifier
        // verdict, but pin `finishedAt` to the writer's wall clock
        // so the duration in the trace is just the writer call
        // (the optional continuation rewrite falls under
        // generating_pieces accounting).
        await recordTiming(db, {
          briefingId,
          userId,
          stepKey: "teaching_piece",
          startedAt: pieceStartedAt,
          finishedAt: writerFinishedAt,
          itemsProcessed: 1,
          modelUsed: teachingPieceSpec.model,
          metadata: {
            conceptName: target.conceptName,
            pieceType: piece.pieceType,
            targetDepth: target.depthScore,
            ok: true,
            continuation: classification
              ? {
                  classification: classification.classification,
                  predecessor_title: classification.predecessor?.title ?? null,
                  reason: classification.reason ?? null,
                }
              : null,
          },
        });

        if (classification?.classification === "REDUNDANT" && classification.predecessor) {
          const pred = classification.predecessor;
          redundantDrafts.push({
            predecessor_id: pred.id,
            predecessor_title: pred.title,
            // Snapshot the predecessor's briefing date so the chip can
            // deep-link without a second query. Cheap because we already
            // pulled the row.
            predecessor_briefing_date: pred.briefingDate,
            predecessor_series_id: pred.seriesId,
            predecessor_part_number: pred.partNumber,
            reason: classification.reason,
          });
          pieceDetails.push(`↺ ${target.conceptName} — redundant with "${pred.title}"`);
          // Don't insert. Skip to next piece in the batch.
          continue;
        }

        // ADDITIVE: re-run teaching generation with the predecessor
        // context so the body opens with a real callback ("Last time we
        // looked at..."). Without this re-run, the body reads as a
        // standalone piece with a Part-N badge slapped on top — jarring.
        let seriesId: string | null = null;
        let partNumber: number | null = null;
        if (classification?.classification === "ADDITIVE_CONTINUATION" && classification.predecessor) {
          const pred = classification.predecessor;

          // Backfill the predecessor's series identity if it was a
          // standalone until now. The first time a series has more than
          // one part, we promote the predecessor to Part 1 retroactively.
          if (!pred.seriesId) {
            const newSeriesId = genId("pieceSeries");
            await db
              .prepare(`UPDATE teaching_pieces SET series_id = ?, part_number = 1 WHERE id = ? AND user_id = ?`)
              .bind(newSeriesId, pred.id, userId)
              .run();
            seriesId = newSeriesId;
            partNumber = 2;
          } else {
            seriesId = pred.seriesId;
            // The new piece is the next part after the highest existing
            // part number in the series. We re-query rather than
            // computing pred.partNumber + 1 because parallel drafts in
            // the same batch could otherwise collide on the same number.
            const maxRow = await db
              .prepare(`SELECT MAX(part_number) AS max_part FROM teaching_pieces WHERE series_id = ? AND user_id = ?`)
              .bind(seriesId, userId)
              .first<{ max_part: number | null }>();
            partNumber = (maxRow?.max_part ?? pred.partNumber ?? 1) + 1;
          }

          try {
            const continuationPiece = await generateTeachingPiece(db, userId, llm, target, {
              modelSpec: teachingPieceSpec,
              aboutStatement,
              focusStatement,
              continuation: {
                predecessorTitle: pred.title,
                predecessorDate: pred.briefingDate,
                predecessorExcerpt: pred.bodyExcerpt,
                newPartNumber: partNumber,
              },
            });
            piece = continuationPiece;
          } catch (err) {
            // If the rewrite fails, fall back to the original draft —
            // the Part-N badge will still appear, the body just won't
            // have a callback opener. That's a better failure mode than
            // dropping the piece outright.
            console.warn("[continuation] rewrite failed; using original draft:", err);
          }
        }

        pieceDetails.push(`✓ ${piece.title} (${piece.pieceType}, ${piece.readTimeMinutes}m)`);
        const pieceId = genId("teachingPiece");

        // Derive the piece's due_at + due_reason from its sources.
        // When multiple sources have deadlines, we pick the SOONEST as
        // the piece's deadline — the user should always see the most
        // urgent signal so they can prioritize. The reason is copied
        // from whichever source contributed that soonest date so the
        // tooltip explains *why* (e.g. "Linear ticket CIN-1234 is due
        // 2026-04-30").
        let pieceDueAt: string | null = null;
        let pieceDueReason: string | null = null;
        for (const src of target.sourceContext ?? []) {
          if (!src.dueAt) continue;
          if (pieceDueAt === null || src.dueAt < pieceDueAt) {
            pieceDueAt = src.dueAt;
            pieceDueReason = src.dueReason ?? null;
          }
        }

        await db
          .prepare(
            `INSERT INTO teaching_pieces
           (id, user_id, briefing_id, position, title, piece_type, source_type, source_reference,
            selection_reasoning, concepts, target_depth, content, read_time_minutes, model_used,
            source_context, due_at, due_reason, series_id, part_number, focus_version_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
          )
          .bind(
            pieceId,
            userId,
            briefingId,
            position++,
            piece.title,
            piece.pieceType,
            target.sourceType,
            target.sourceReference ?? null,
            target.selectionReasoning,
            JSON.stringify(conceptIds),
            target.depthScore,
            JSON.stringify(piece.content),
            piece.readTimeMinutes,
            piece.modelUsed,
            JSON.stringify(target.sourceContext ?? []),
            pieceDueAt,
            pieceDueReason,
            seriesId,
            partNumber,
            focusVersionId,
          )
          .run();

        if (target.conceptId) writtenByConcept.set(target.conceptId, pieceId);

        // Batched per-piece resource inserts. A teaching piece
        // typically carries 3–5 resources; serial INSERTs ran a
        // round-trip per row, batching collapses them into a single
        // D1 hop without changing semantics.
        if (piece.resources.length > 0) {
          const resourceInsert = db.prepare(
            `INSERT INTO piece_resources (id, user_id, teaching_piece_id, label, url, resource_type, position, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
          );
          const resourceStatements = piece.resources.map((res, i) =>
            resourceInsert.bind(genId("pieceResource"), userId, pieceId, res.label, res.url, res.type, i),
          );
          await db.batch(resourceStatements);
        }
      }
    }
  }

  // Persist the redundant-drafts blob on the briefing in a single
  // write at the end of piece generation. Empty array still gets
  // written so the column transitions from NULL ("never set") to a
  // present-but-empty value once the pipeline has run; the frontend
  // distinguishes the two and only renders the chip when entries exist.
  if (redundantDrafts.length > 0) {
    await db
      .prepare(`UPDATE briefings SET redundant_drafts = ? WHERE id = ?`)
      .bind(JSON.stringify(redundantDrafts), briefingId)
      .run();
  }

  await recordTiming(db, {
    briefingId,
    userId,
    stepKey: "generating_pieces",
    startedAt: stepStart,
    itemsProcessed: position,
    modelUsed: teachingPieceSpec.model,
    timingId: stepTimingId ?? undefined,
    metadata: { selected: selected.length, generated: position },
  });

  return { position, writtenByConcept };
}
