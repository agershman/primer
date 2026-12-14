/**
 * Inline calibration quiz routes — the per-question flow exposed on
 * the briefing page (next question → answer → assessment → skip).
 *
 * Pairs with [`./baseline.ts`](./baseline.ts) which handles the
 * larger calibration-batch flow. Both share helpers from
 * [`./shared.ts`](./shared.ts).
 *
 * @see ../quiz.ts — assembly entry point
 */

import { Hono } from "hono";
import { stream } from "hono/streaming";
import type { Env, UserContext } from "../../types.js";
import { runAssessment } from "./shared.js";

type AppEnv = { Bindings: Env; Variables: { user: UserContext } };

export const quizInlineRoutes = new Hono<AppEnv>();

quizInlineRoutes.get("/quiz/next", async (c) => {
  const user = c.get("user");

  const quiz = await c.env.DB.prepare(
    `SELECT q.*, c.canonical_name as concept_name, cd.depth_score, cd.confidence
     FROM calibration_quizzes q
     JOIN concepts c ON q.concept_id = c.id
     LEFT JOIN concept_depth cd ON q.concept_id = cd.concept_id
     WHERE q.user_id = ? AND q.status = 'pending'
     ORDER BY cd.confidence ASC, cd.depth_score ASC
     LIMIT 1`,
  )
    .bind(user.userId)
    .first();

  if (!quiz) {
    return c.json({ quiz: null });
  }

  return c.json({
    quiz: {
      id: quiz.id,
      concept: quiz.concept_name,
      conceptId: quiz.concept_id,
      conceptDepth: (quiz.depth_score as number) ?? 0,
      confidence: quiz.confidence ?? null,
      question: quiz.question,
      context: quiz.context,
      type: quiz.quiz_type,
    },
  });
});

quizInlineRoutes.post("/quiz/:id/answer", async (c) => {
  const user = c.get("user");
  const quizId = c.req.param("id");
  const body = await c.req.json<{ answer: string }>();

  if (typeof body.answer !== "string" || !body.answer.trim()) return c.json({ error: "Answer required" }, 400);
  const db = c.env.DB;
  // Claim the question before paying for a grade. A dead Worker leaves
  // a pending question that can be reclaimed after five minutes.
  const claim = await db
    .prepare(
      `UPDATE calibration_quizzes SET user_answer = ?, completed_at = datetime('now')
     WHERE id = ? AND user_id = ? AND status = 'pending'
       AND (completed_at IS NULL OR completed_at < datetime('now','-5 minutes'))`,
    )
    .bind(body.answer, quizId, user.userId)
    .run();
  if (!claim.meta.changes) return c.json({ error: "Question already submitted or unavailable" }, 409);

  // Keep the request alive until the actual score is available. Returning
  // zeros and grading after the response could lose slow assessments.
  const grade = runAssessment(c.env, db, user.userId, quizId, body.answer, user.settings.signalSurfaceMap).catch(
    async (error) => {
      console.error("[quiz] Assessment failed:", error);
      await db
        .prepare(
          "UPDATE calibration_quizzes SET completed_at = NULL WHERE id = ? AND user_id = ? AND status = 'pending'",
        )
        .bind(quizId, user.userId)
        .run();
      return { error: "Assessment failed" };
    },
  );
  c.executionCtx.waitUntil(grade);
  c.header("Content-Type", "application/json; charset=utf-8");
  c.header("Cache-Control", "no-store");
  return stream(c, async (out) => {
    await out.write(" ");
    const heartbeat = setInterval(() => void out.write(" "), 25_000);
    try {
      await out.write(JSON.stringify(await grade));
    } finally {
      clearInterval(heartbeat);
    }
  });
});

quizInlineRoutes.get("/quiz/:id/assessment", async (c) => {
  const user = c.get("user");
  const quizId = c.req.param("id");

  const quiz = await c.env.DB.prepare(
    `SELECT assessed_depth, assessment_reasoning, assessment_gaps,
            assessment_learning_path, model_used
     FROM calibration_quizzes WHERE id = ? AND user_id = ?`,
  )
    .bind(quizId, user.userId)
    .first<{
      assessed_depth: number | null;
      assessment_reasoning: string | null;
      assessment_gaps: string | null;
      assessment_learning_path: string | null;
      model_used: string | null;
    }>();

  if (!quiz) {
    return c.json({ error: "Quiz not found" }, 404);
  }

  if (quiz.assessed_depth == null) {
    return c.json({ pending: true });
  }

  return c.json({
    assessedDepth: quiz.assessed_depth,
    reasoning: quiz.assessment_reasoning ?? "",
    gaps: quiz.assessment_gaps ? JSON.parse(quiz.assessment_gaps) : { summary: "", specifics: [] },
    learningPath: quiz.assessment_learning_path ? JSON.parse(quiz.assessment_learning_path) : [],
    pending: false,
  });
});

quizInlineRoutes.post("/quiz/:id/skip", async (c) => {
  const user = c.get("user");
  const quizId = c.req.param("id");

  const skipped = await c.env.DB.prepare(
    `UPDATE calibration_quizzes SET status = 'skipped',
     completed_at = datetime('now') WHERE id = ? AND user_id = ? AND status = 'pending' AND (completed_at IS NULL OR completed_at < datetime('now','-5 minutes'))`,
  )
    .bind(quizId, user.userId)
    .run();

  if (!skipped.meta.changes) return c.json({ error: "Question already submitted or unavailable" }, 409);
  return c.json({ ok: true });
});
