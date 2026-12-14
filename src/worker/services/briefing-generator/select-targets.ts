import { BRIEFING_RULES } from "../../config/constants.js";
import { type getActiveConcepts, type getAllConcepts, getRecentBriefingConceptIds } from "../../db/queries.js";
import type { ModelSpec } from "../../integrations/llm/types.js";
import type { WorkContextItem } from "../../sources/index.js";
import { type FocusScoreResult, type FocusScorerCandidate, scoreCandidatesAgainstFocus } from "../focus-scorer.js";
import { recordTiming, startTiming } from "../timing.js";
import type { RunContext } from "./context.js";
import type { scanForRelatedItems } from "./scan.js";
import { updateProgress } from "./shared.js";

interface SourceDescriptor {
  type: string;
  id?: string;
  title?: string;
  url?: string;
  channel?: string;
  summary?: string;
  source?: string;
  /** ISO timestamp; copied from the underlying WorkContextItem so
   *  the teaching-piece insert can compute the soonest deadline
   *  across all of a piece's sources. */
  dueAt?: string | null;
  /** Human-readable rationale for the deadline (e.g. "Linear ticket
   *  CIN-1234 is due 2026-04-30"). Surfaced as the "Due in 3 days"
   *  badge tooltip on the frontend. */
  dueReason?: string | null;
}

export interface TeachingTarget {
  conceptName: string;
  conceptId: string;
  depthScore: number;
  category?: string;
  sourceType: "current-work" | "adjacent" | "decay-recalibrate";
  sourceReference?: string;
  sourceDescription?: string;
  selectionReasoning: string;
  priority: number;
  sourceContext: SourceDescriptor[];
}

export async function selectTargets(
  run: RunContext,
  {
    workContext,
    activeConcepts,
    allConcepts,
    existingPieceConceptIds,
    isAdditiveRefresh,
    adjacentStep,
    focusScoringSpec,
  }: {
    workContext: WorkContextItem[];
    activeConcepts: Awaited<ReturnType<typeof getActiveConcepts>>;
    allConcepts: Awaited<ReturnType<typeof getAllConcepts>>;
    existingPieceConceptIds: Set<string>;
    isAdditiveRefresh: boolean;
    adjacentStep: Awaited<ReturnType<typeof scanForRelatedItems>>["adjacentStep"];
    focusScoringSpec: ModelSpec;
  },
) {
  const { db, userId, briefingId, llm, focusStatement } = run;
  const stepStart = Date.now();
  const stepTimingId = await startTiming(db, { briefingId, userId, stepKey: "selecting", startedAt: stepStart });
  await updateProgress(db, briefingId, "selecting", "Selecting teaching targets...");

  // Step 6: Select teaching targets
  const recentConceptIds = await getRecentBriefingConceptIds(db, userId, BRIEFING_RULES.NO_REPEAT_WITHIN_DAYS);
  const recentSet = new Set(recentConceptIds);

  // Build a lookup of which work items mention each concept name so we can
  // attach provenance to current-work teaching pieces.
  function findRelatedWorkItems(conceptName: string): { sources: SourceDescriptor[]; bestDescription?: string } {
    const lower = conceptName.toLowerCase();
    const sources: SourceDescriptor[] = [];
    let bestDescription: string | undefined;
    let bestDescLen = 0;

    for (const item of workContext) {
      const text = `${item.title} ${item.description ?? ""}`.toLowerCase();
      if (text.includes(lower)) {
        sources.push({
          type: item.type,
          id: item.id,
          title: item.title,
          url: item.url,
          dueAt: item.dueAt ?? null,
          dueReason: item.dueReason ?? null,
        });

        const descLen = item.description?.length ?? 0;
        if (descLen > bestDescLen) {
          bestDescLen = descLen;
          bestDescription = item.description;
        }
      }
    }
    return { sources: sources.slice(0, 5), bestDescription };
  }

  const candidates: TeachingTarget[] = [];

  // P1 (bookmark): every bookmarked work item gets a candidate.
  // Bookmarks are an explicit user opt-in ("teach me from this")
  // and must reliably produce a piece — they bypass both the depth
  // filter (priority 2 requires `depth_score < 3`) and the
  // NO_REPEAT_WITHIN_DAYS recent-concept filter. The only dedupe
  // applied here is the additive-refresh `existingPieceConceptIds`
  // guard, which prevents a same-briefing duplicate insert.
  //
  // Concept selection per bookmark: pick the lowest-depth concept
  // whose canonical name appears in the bookmarked item's text. If
  // no extracted concept matches, fall back to a concept-less
  // candidate keyed off the bookmark's title — `generateTeachingPiece`
  // handles missing conceptIds gracefully (same path adjacent items
  // without a matched concept already use).
  const bookmarkedItems = workContext.filter((i) => i.bookmarked);
  const bookmarkConceptIds = new Set<string>();
  for (const item of bookmarkedItems) {
    // Build the source description shown to the teaching-piece
    // writer. When the thread has specifically-bookmarked messages
    // (the user flagged individual replies or the root with
    // `:bookmark:`), pre-pend them as an [EMPHASIS] block so the
    // writer leans on the user's explicit pick(s) instead of treating
    // every reply equally. Without this the writer only sees the
    // generic thread description and the in-thread emphasis is lost.
    const emphasisBlock =
      item.bookmarkedExcerpts && item.bookmarkedExcerpts.length > 0
        ? `[EMPHASIS — messages within this thread the reader explicitly bookmarked; weight them above the surrounding thread content]:\n${item.bookmarkedExcerpts
            .slice(0, 5)
            .map((e, i) => `${i + 1}. ${e.slice(0, 400)}`)
            .join("\n")}`
        : null;
    const enrichedDescription = emphasisBlock
      ? item.description
        ? `${emphasisBlock}\n\n${item.description}`
        : emphasisBlock
      : item.description;

    // Include the bookmarked excerpts in the concept-match haystack
    // so a thread whose excerpts call out a different concept than
    // the title can still anchor to the user's emphasis.
    const haystack =
      `${item.title} ${item.description ?? ""} ${(item.bookmarkedExcerpts ?? []).join(" ")}`.toLowerCase();
    const matched = activeConcepts
      .filter((c) => haystack.includes(c.canonical_name.toLowerCase()))
      .filter((c) => !existingPieceConceptIds.has(c.id))
      .sort((a, b) => (a.depth_score ?? 0) - (b.depth_score ?? 0));

    const sourceCtx: SourceDescriptor = {
      type: item.type,
      id: item.id,
      title: item.title,
      url: item.url,
      dueAt: item.dueAt ?? null,
      dueReason: item.dueReason ?? null,
    };

    if (matched.length > 0) {
      const concept = matched[0];
      if (bookmarkConceptIds.has(concept.id)) continue;
      bookmarkConceptIds.add(concept.id);
      candidates.push({
        conceptName: concept.canonical_name,
        conceptId: concept.id,
        depthScore: concept.depth_score ?? 0,
        sourceType: "current-work",
        sourceDescription: enrichedDescription,
        selectionReasoning: `Bookmarked source: "${item.title.slice(0, 80)}"`,
        priority: 1,
        sourceContext: [sourceCtx],
      });
    } else {
      // No extracted concept matched the bookmarked item — fall back
      // to a synthesized target so the bookmark still produces a
      // piece. `conceptId: ""` mirrors how adjacent items without a
      // matched concept are handled; downstream selection treats an
      // empty id as "no concept-graph dedupe key" without crashing.
      const fallbackName = item.title.replace(/^🔖\s*/, "").slice(0, 80) || "bookmarked-message";
      candidates.push({
        conceptName: fallbackName,
        conceptId: "",
        depthScore: 0,
        sourceType: "current-work",
        sourceDescription: enrichedDescription,
        selectionReasoning: `Bookmarked source (no matching concept): "${item.title.slice(0, 80)}"`,
        priority: 1,
        sourceContext: [sourceCtx],
      });
    }
  }

  // P2: Low-depth concepts from active work. On an additive refresh,
  // skip concepts that already have a piece on this briefing — the
  // whole point of preserving existing pieces is that we don't
  // re-teach what's already there. Also skip concepts already
  // claimed by the P1 bookmark tier so we don't double-book.
  const activeWorkConcepts = activeConcepts
    .filter(
      (c) =>
        !recentSet.has(c.id) &&
        (c.depth_score ?? 0) < 3 &&
        !existingPieceConceptIds.has(c.id) &&
        !bookmarkConceptIds.has(c.id),
    )
    .sort((a, b) => (a.depth_score ?? 0) - (b.depth_score ?? 0));

  for (const concept of activeWorkConcepts) {
    const { sources, bestDescription } = findRelatedWorkItems(concept.canonical_name);
    candidates.push({
      conceptName: concept.canonical_name,
      conceptId: concept.id,
      depthScore: concept.depth_score ?? 0,
      sourceType: "current-work",
      sourceDescription: bestDescription,
      selectionReasoning: `Active concept with depth ${(concept.depth_score ?? 0).toFixed(1)} — below fluency threshold`,
      priority: 2,
      sourceContext: sources,
    });
  }

  // P2: Adjacent external. Adjacent candidates whose matched concept
  // is already covered get filtered out on the additive path; an
  // adjacent without a matched concept still has no concept-id
  // dedupe key, so it passes through (acceptable — the article URL
  // dedupe is handled separately at insert time).
  for (const adj of adjacentStep.data.relevant.slice(0, 3)) {
    const matchedConcept = allConcepts.find((c) =>
      adj.relevanceConcepts.some((rc) => rc.toLowerCase() === c.canonical_name),
    );
    if (matchedConcept && existingPieceConceptIds.has(matchedConcept.id)) continue;
    candidates.push({
      conceptName: adj.relevanceConcepts[0] ?? adj.title,
      conceptId: matchedConcept?.id ?? "",
      depthScore: matchedConcept?.depth_score ?? 0,
      sourceType: "adjacent",
      sourceReference: adj.url,
      selectionReasoning: `Adjacent article "${adj.title}" (relevance: ${adj.relevanceScore.toFixed(2)})`,
      priority: 3,
      sourceContext: [
        {
          type: adj.source,
          title: adj.title,
          url: adj.url,
          summary: adj.summary,
          source: adj.source,
        },
      ],
    });
  }

  // P4: Decayed concepts. Same additive-refresh dedupe as above.
  const decayedConcepts = allConcepts
    .filter((c) => c.decay_warned_at && !recentSet.has(c.id) && !existingPieceConceptIds.has(c.id))
    .sort((a, b) => (a.depth_score ?? 0) - (b.depth_score ?? 0));

  for (const concept of decayedConcepts.slice(0, 2)) {
    candidates.push({
      conceptName: concept.canonical_name,
      conceptId: concept.id,
      depthScore: concept.depth_score ?? 0,
      sourceType: "decay-recalibrate",
      selectionReasoning: `Concept decaying from disuse — last exposed ${concept.last_exposed_at}`,
      priority: 4,
      sourceContext: [
        {
          type: "decay",
          title: concept.canonical_name,
          summary: `Last exposed ${concept.last_exposed_at ?? "unknown"}`,
        },
      ],
    });
  }

  // Score candidates against the user's current focus statement so
  // the focus actually steers selection — not just extraction. One
  // LLM call covers all candidates in this briefing. Skipped entirely
  // when the user has no focus set, in which case the sort below
  // falls back to the historical priority + depth ordering.
  //
  // Use the candidate's `conceptId` when present; for adjacent items
  // without a matched concept, fall back to a synthetic key built
  // from the candidate's array index so we can still re-rank them.
  let focusScores = new Map<string, FocusScoreResult>();
  if (focusStatement && focusStatement.trim().length > 0 && candidates.length > 0) {
    const scorerInputs: FocusScorerCandidate[] = candidates.map((c, i) => ({
      id: c.conceptId || `__cand_${i}__`,
      name: c.conceptName,
      category: c.category,
      context: c.selectionReasoning,
    }));
    focusScores = await scoreCandidatesAgainstFocus(db, userId, llm, focusStatement, scorerInputs, focusScoringSpec);
  }
  const focusScoreFor = (c: TeachingTarget, i: number): number => {
    const key = c.conceptId || `__cand_${i}__`;
    // Missing scores default to 0.5 (neutral) so unscored candidates
    // don't get penalized to the bottom of their priority tier when
    // the LLM returns a partial response.
    return focusScores.get(key)?.score ?? 0.5;
  };
  const focusReasonFor = (c: TeachingTarget, i: number): string => {
    const key = c.conceptId || `__cand_${i}__`;
    return focusScores.get(key)?.reason ?? "";
  };

  // Apply selection constraints. On the additive-refresh path the
  // cap shrinks to MAX_REFRESH_ADDITIONS so a chain of refreshes
  // doesn't grow a briefing without bound, and the
  // "must include 1 current-work piece" / MIN_PIECES invariants are
  // already satisfied by the preserved pieces — we don't re-enforce
  // them.
  const maxNewPieces = isAdditiveRefresh ? BRIEFING_RULES.MAX_REFRESH_ADDITIONS : BRIEFING_RULES.MAX_PIECES;
  const selected: TeachingTarget[] = [];
  const usedConceptIds = new Set<string>();
  let adjacentCount = 0;
  let decayCount = 0;
  let hasCurrentWork = false;

  // Sort by priority tier first (preserves P1/P2/P4 + min-current-work
  // invariants), then within each tier by focus relevance descending,
  // then by depth ascending (teach the weakest concept first). With
  // no focus statement, focusScoreFor returns 0.5 uniformly so this
  // collapses to today's priority + depth ordering.
  const indexed = candidates.map((c, i) => ({ c, i }));
  indexed.sort((a, b) => {
    if (a.c.priority !== b.c.priority) return a.c.priority - b.c.priority;
    const fa = focusScoreFor(a.c, a.i);
    const fb = focusScoreFor(b.c, b.i);
    if (fa !== fb) return fb - fa;
    return (a.c.depthScore ?? 0) - (b.c.depthScore ?? 0);
  });
  const sorted = indexed.map((x) => x.c);

  // Track why each candidate was kept or dropped, in pre-sort
  // order, for the pipeline trace. `selected: true` means it made
  // the final cut; otherwise `droppedReason` carries the first cap
  // it tripped. Order within the array mirrors the sorted order so
  // the trace renders highest-priority candidates first.
  type CandidateOutcome = {
    conceptName: string;
    conceptId: string;
    priority: number;
    depthScore: number;
    sourceType: string;
    focusScore: number;
    focusReason: string;
    selected: boolean;
    droppedReason: string | null;
  };
  const candidateOutcomes: CandidateOutcome[] = [];
  const outcomeByCandidate = new Map<TeachingTarget, CandidateOutcome>();
  for (let i = 0; i < indexed.length; i++) {
    const c = indexed[i].c;
    const outcome: CandidateOutcome = {
      conceptName: c.conceptName,
      conceptId: c.conceptId,
      priority: c.priority,
      depthScore: c.depthScore,
      sourceType: c.sourceType,
      focusScore: focusScoreFor(c, indexed[i].i),
      focusReason: focusReasonFor(c, indexed[i].i),
      selected: false,
      droppedReason: null,
    };
    candidateOutcomes.push(outcome);
    outcomeByCandidate.set(c, outcome);
  }

  for (const candidate of sorted) {
    const outcome = outcomeByCandidate.get(candidate);
    if (selected.length >= maxNewPieces) {
      if (outcome) outcome.droppedReason ??= "cap_max_pieces";
      continue;
    }
    if (candidate.conceptId && usedConceptIds.has(candidate.conceptId)) {
      if (outcome) outcome.droppedReason ??= "duplicate_concept";
      continue;
    }

    if (candidate.sourceType === "adjacent") {
      if (adjacentCount >= BRIEFING_RULES.MAX_ADJACENT_PIECES) {
        if (outcome) outcome.droppedReason ??= "cap_adjacent";
        continue;
      }
      adjacentCount++;
    }
    if (candidate.sourceType === "decay-recalibrate") {
      if (decayCount >= BRIEFING_RULES.MAX_DECAY_PIECES) {
        if (outcome) outcome.droppedReason ??= "cap_decay";
        continue;
      }
      decayCount++;
    }
    if (candidate.sourceType === "current-work") {
      hasCurrentWork = true;
    }

    selected.push(candidate);
    if (outcome) outcome.selected = true;
    if (candidate.conceptId) usedConceptIds.add(candidate.conceptId);
  }

  // Ensure at least 1 from current work — only on a fresh
  // generation. On an additive refresh the existing pieces already
  // satisfy this invariant, and the user explicitly wants the new
  // pieces to follow their current focus signal regardless of
  // source type.
  if (!isAdditiveRefresh && !hasCurrentWork && selected.length > 0 && activeWorkConcepts.length > 0) {
    const fallback = activeWorkConcepts.find((c) => !usedConceptIds.has(c.id));
    if (fallback) {
      if (selected.length >= maxNewPieces) selected.pop();
      const fallbackCtx = findRelatedWorkItems(fallback.canonical_name);
      selected.push({
        conceptName: fallback.canonical_name,
        conceptId: fallback.id,
        depthScore: fallback.depth_score ?? 0,
        sourceType: "current-work",
        sourceDescription: fallbackCtx.bestDescription,
        selectionReasoning: "Fallback: ensure at least one current-work piece",
        priority: 2,
        sourceContext: fallbackCtx.sources,
      });
    }
  }

  // Ensure minimum — only on a fresh generation. Additive refreshes
  // can legitimately produce zero new pieces (nothing in the user's
  // updated focus mapped to an uncovered concept), and that's fine
  // — the existing briefing remains intact.
  if (!isAdditiveRefresh) {
    while (selected.length < BRIEFING_RULES.MIN_PIECES && candidates.length > selected.length) {
      const next = sorted.find((c) => !selected.includes(c) && (!c.conceptId || !usedConceptIds.has(c.conceptId)));
      if (!next) break;
      selected.push(next);
      const nextOutcome = outcomeByCandidate.get(next);
      if (nextOutcome) {
        nextOutcome.selected = true;
        nextOutcome.droppedReason = null;
      }
      if (next.conceptId) usedConceptIds.add(next.conceptId);
    }
  }

  // Selecting is fast; record before kicking off generation.
  await recordTiming(db, {
    briefingId,
    userId,
    stepKey: "selecting",
    startedAt: stepStart,
    itemsProcessed: selected.length,
    timingId: stepTimingId ?? undefined,
    metadata: {
      candidates: candidates.length,
      outcomes: candidateOutcomes,
    },
  });

  return { selected, candidates };
}
