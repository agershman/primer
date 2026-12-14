/**
 * Briefing lifecycle endpoints — cancel, reset, and the canonical
 * "streaming response + ctx.waitUntil + notification" generate flow.
 *
 * The generate handler is the reference implementation that new
 * long-running routes elsewhere in the codebase should pattern-match
 * against (see [ADR 0005](../../../../dev-docs/adrs/0005-streaming-plus-waituntil.md)).
 *
 * - POST `/briefing/cancel`   — cooperative cancel of an in-flight run
 * - POST `/briefing/reset`    — force-reset today's row (zombie escape)
 * - POST `/briefing/generate` — kick off a fresh generation
 *
 * @see ../briefing.ts — assembly entry point
 */

import { Hono } from "hono";
import { createNotification, transitionNotification } from "../../db/notifications-queries.js";
import type { Env, UserContext } from "../../types.js";
import { BRIEFING_NOTIFICATION_KIND, isZombie, todayFor } from "./shared.js";

type AppEnv = { Bindings: Env; Variables: { user: UserContext } };

export const briefingLifecycleRoutes = new Hono<AppEnv>();

briefingLifecycleRoutes.post("/briefing/cancel", async (c) => {
  const user = c.get("user");
  const today = todayFor(user);

  const briefing = await c.env.DB.prepare(
    "SELECT id, status, updated_at FROM briefings WHERE user_id = ? AND briefing_date = ?",
  )
    .bind(user.userId, today)
    .first<{ id: string; status: string; updated_at: string }>();

  if (!briefing) {
    return c.json({ error: "No briefing to cancel" }, 404);
  }
  if (briefing.status !== "generating") {
    return c.json({ error: "Briefing is not currently generating" }, 400);
  }

  // Cancel flag lives in its own column so that concurrent updateProgress
  // calls (which replace the metadata JSON) can't stomp it.
  await c.env.DB.prepare("UPDATE briefings SET cancel_requested = 1, updated_at = datetime('now') WHERE id = ?")
    .bind(briefing.id)
    .run();

  return c.json({ ok: true, briefingId: briefing.id });
});

// Force-reset today's briefing — nukes the row regardless of status. Use
// this to escape zombied generations (stuck fetches, orphaned workers) when
// cooperative cancellation can't reach a checkpoint.
briefingLifecycleRoutes.post("/briefing/reset", async (c) => {
  const user = c.get("user");
  const today = todayFor(user);

  const existing = await c.env.DB.prepare("SELECT id FROM briefings WHERE user_id = ? AND briefing_date = ?")
    .bind(user.userId, today)
    .first<{ id: string }>();

  if (existing) {
    await c.env.DB.prepare(
      `UPDATE calibration_quizzes SET teaching_piece_id = NULL
         WHERE user_id = ? AND teaching_piece_id IN (
           SELECT id FROM teaching_pieces WHERE briefing_id = ?
         )`,
    )
      .bind(user.userId, existing.id)
      .run();
  }

  const result = await c.env.DB.prepare("DELETE FROM briefings WHERE user_id = ? AND briefing_date = ?")
    .bind(user.userId, today)
    .run();

  const deleted = (result.meta?.changes ?? 0) > 0;
  return c.json({ ok: true, deleted });
});

briefingLifecycleRoutes.post("/briefing/generate", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const env = c.env;
  const today = todayFor(user);

  const existing = await db
    .prepare(
      "SELECT id, status, updated_at, metadata, last_heartbeat FROM briefings WHERE user_id = ? AND briefing_date = ?",
    )
    .bind(user.userId, today)
    .first<{
      id: string;
      status: string;
      updated_at: string;
      metadata: string | null;
      last_heartbeat: string | null;
    }>();

  if (
    existing?.status === "generating" &&
    !isZombie(existing.status, existing.updated_at, existing.metadata, existing.last_heartbeat)
  ) {
    return c.json({ status: "generating", pollUrl: "/api/briefing/status" }, 202);
  }

  // Compare and set even after the initial lookup. Two simultaneous
  // refreshes can both read the same completed row. Only the winner
  // should call providers, append pieces and own a notification.
  const { genId } = await import("../../db/queries.js");
  const briefingId = existing?.id ?? genId("briefing");
  const start = JSON.stringify({
    step: "starting",
    stepLabel: existing ? "Refreshing briefing..." : "Starting generation...",
  });
  const claim = existing
    ? await db
        .prepare(
          `UPDATE briefings SET status = 'generating', cancel_requested = 0,
          metadata = ?, updated_at = datetime('now'), last_heartbeat = datetime('now'),
          generated_at = datetime('now')
         WHERE id = ? AND status = ? AND updated_at = ? AND last_heartbeat IS ? AND metadata IS ?`,
        )
        .bind(start, briefingId, existing.status, existing.updated_at, existing.last_heartbeat, existing.metadata)
        .run()
    : await db
        .prepare(
          `INSERT INTO briefings (id, user_id, briefing_date, generated_at, status, metadata, created_at, updated_at)
         VALUES (?, ?, ?, datetime('now'), 'generating', ?, datetime('now'), datetime('now'))
         ON CONFLICT(user_id, briefing_date) DO NOTHING`,
        )
        .bind(briefingId, user.userId, today, start)
        .run();
  if (!claim.meta.changes) {
    return c.json({ status: "generating", pollUrl: "/api/briefing/status" }, 202);
  }

  // Stale briefing_generation notifications from a previous run get
  // dismissed here so a fresh kick-off owns its own notification row.
  // Without this, two consecutive refreshes would leave two
  // in_progress rows in the bell with no owner — the second one would
  // be the truth, but the first would still claim "in flight" until
  // the maintenance sweep eventually reaped it. Targeted UPDATE
  // keyed by kind + user, so we don't touch unrelated kinds.
  await db
    .prepare(
      `UPDATE notifications SET status = 'dismissed', updated_at = datetime('now')
       WHERE user_id = ? AND kind = ? AND status = 'in_progress'`,
    )
    .bind(user.userId, BRIEFING_NOTIFICATION_KIND)
    .run();

  // Fire-and-forget notification at the start of generation. The bell
  // will pick it up on its next poll (4s when anything's in_progress)
  // so the user sees "Generating today's briefing" land in their
  // tray right away.
  //
  // Failure to create the notification is non-fatal — generation
  // proceeds either way, the user just doesn't get the bell ping. We
  // don't want a transient D1 hiccup on this row to abort the whole
  // refresh.
  let notificationId: string | null = null;
  try {
    const n = await createNotification(db, user.userId, {
      kind: BRIEFING_NOTIFICATION_KIND,
      title: "Generating today's briefing",
      body: "We'll let you know when it's ready.",
      actionUrl: "/",
      status: "in_progress",
      payload: { briefingId, briefingDate: today },
    });
    notificationId = n.id;
  } catch (err) {
    console.warn("[generate] Failed to create notification:", err);
  }

  // Pass the middleware-loaded settings straight through. The earlier
  // shape pulled only `source_config`, `budget_cap_monthly`, and
  // `relevance_threshold` — silently dropping `enabled_source_ids`,
  // `filter_prompt`, and `source_filter_overrides`. The dropped
  // `enabledSourceIds` then arrived at the adjacent-scanner call as
  // `userSettings?.enabledSourceIds ?? []` (an empty array), which
  // `adjacent-scanner.ts` reads as "filter every feed out" — so
  // every refresh produced zero adjacent candidates, the selector
  // had nothing to pick, and the briefing finalized as
  // `no_candidates`. Reusing `user.settings` (already loaded by the
  // user-context middleware) puts every column the pipeline expects
  // back on the wire in one place.
  const userSettings = user.settings;

  // Run generation while keeping the response stream alive.
  //
  // Why streaming instead of awaiting inline: Cloudflare's edge will
  // 524 a request that doesn't return its first byte within ~100s.
  // A briefing with multiple teaching pieces (each a Sonnet call) plus
  // the continuation classifier (Haiku per draft, plus a full rewrite
  // on ADDITIVE outcomes) routinely exceeds that budget. Awaiting
  // inline returns the full JSON only after generation finishes — far
  // past 100s on busy days, so the user sees a Cloudflare HTML error
  // page instead of progress.
  //
  // The fix: write a single space byte immediately (resets the
  // edge's first-byte timer), then a space every 25s as a heartbeat
  // (well below any idle-connection limit), and finally write the
  // result JSON when generation finishes. Heartbeats are pure
  // whitespace, so the concatenated body remains valid JSON — the
  // frontend's `apiPost` (which calls `res.json()`) tolerates leading
  // whitespace, so no client change needed.
  //
  // waitUntil gives a disconnected request up to 30 more seconds.
  // Longer runs still depend on the open stream. See ADR 0005.
  const { generateDailyBriefing } = await import("../../services/briefing-generator.js");
  const generationPromise = generateDailyBriefing(db, user.userId, env, briefingId, userSettings);

  // Notification side-effect chain. Wraps the generation promise
  // with success / failure handlers that transition the bell row.
  // Both consumers (the response stream below AND the waitUntil
  // hold) await the same source promise — promises support multiple
  // consumers, so this isn't a fork.
  //
  // The generator can resolve with a failed result. The stream and
  // notification must both use the same outcome, even after a retry.
  const generationWithNotification = generationPromise.then(
    async (result) => {
      if (!notificationId) return;
      try {
        const { status, reason } = result;
        if (status === "generated" && result.addedPieces === 0) {
          await transitionNotification(db, user.userId, notificationId, {
            status: "ready",
            title: "No new lessons today",
            body: "No new topics matched your sources and focus.",
            actionUrl: "/",
          });
        } else if (status === "generated") {
          await transitionNotification(db, user.userId, notificationId, {
            status: "ready",
            title: "Today's briefing is ready",
            body: "Click to read it.",
            actionUrl: "/",
          });
        } else if (status === "partial") {
          await transitionNotification(db, user.userId, notificationId, {
            status: "ready",
            title: "Today's briefing is ready (partial)",
            body: "Some sections couldn't be generated — click to see what landed.",
            actionUrl: "/",
          });
        } else {
          const cancelled = reason === "cancelled";
          await transitionNotification(db, user.userId, notificationId, {
            status: "failed",
            title: cancelled ? "Briefing generation cancelled" : "Briefing generation failed",
            body: cancelled
              ? "You stopped this run."
              : reason === "monthly_budget_exceeded" || reason === "missing_provider"
                ? result.errors[0]
                : reason === "source_error"
                  ? "Check your sources and AI settings."
                  : "No lessons could be written. Check your AI settings.",
            actionUrl: "/",
          });
        }
      } catch (err) {
        console.warn("[generate] Failed to transition notification:", err);
      }
    },
    async (err) => {
      if (!notificationId) return;
      const msg = err instanceof Error ? err.message : String(err);
      const cancelled = /cancel/i.test(msg);
      try {
        await transitionNotification(db, user.userId, notificationId, {
          status: "failed",
          title: cancelled ? "Briefing generation cancelled" : "Briefing generation failed",
          body: cancelled ? "You stopped this run." : "Check your sources and AI settings.",
          actionUrl: "/",
        });
      } catch (transitionErr) {
        console.warn("[generate] Failed to transition notification on failure:", transitionErr);
      }
    },
  );

  // Allow a short grace period after a disconnect.
  c.executionCtx.waitUntil(generationWithNotification);

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      let closed = false;
      const safeEnqueue = (s: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(s));
        } catch {
          closed = true;
        }
      };

      // First byte goes out immediately so the edge timer is reset
      // before generation has even begun reading work signals.
      safeEnqueue(" ");

      const heartbeat = setInterval(() => safeEnqueue(" "), 25_000);

      try {
        const { status, reason, addedPieces } = await generationPromise;
        safeEnqueue(JSON.stringify({ status, briefingId, reason, addedPieces }));
      } catch (err) {
        console.error("[generate] Generation failed:", err);
        try {
          await db
            .prepare(`UPDATE briefings SET status = 'failed', metadata = ?, updated_at = datetime('now') WHERE id = ?`)
            .bind(
              JSON.stringify({
                step: "failed",
                stepLabel: "Generation failed",
                reason: "generation_error",
              }),
              briefingId,
            )
            .run();
        } catch (dbErr) {
          console.error("[generate] Failed to mark briefing failed:", dbErr);
        }
        safeEnqueue(JSON.stringify({ status: "failed", reason: "generation_error", briefingId }));
      } finally {
        clearInterval(heartbeat);
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      // Disable any intermediate buffering so each heartbeat reaches
      // the edge immediately. Cloudflare honours this on Workers
      // responses.
      "Cache-Control": "no-cache, no-store",
      "X-Accel-Buffering": "no",
    },
  });
});
