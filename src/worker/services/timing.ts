import { genId } from "../db/queries.js";

/**
 * Per-step timing capture for briefing generation analytics.
 *
 * The generator emits one row per pipeline step (work_context, concepts,
 * adjacent, etc.) and one row per teaching piece. Aggregations live in
 * /api/analytics/* — see routes/analytics.ts.
 *
 * Eager-start pattern: `startTiming` writes a tombstone row at step entry
 * with `finished_at = ''` and `duration_ms = 0`. If the worker dies
 * mid-step, the row persists as evidence of where generation stopped.
 * `recordTiming` then UPDATEs the row with real values on completion.
 * Steps that still use the legacy INSERT-only path (e.g. per-piece fanout)
 * continue to work — `recordTiming` falls back to INSERT when no
 * `timingId` is provided.
 *
 * Failure-safe: if a timing write fails, we log and swallow. We never want
 * analytics infrastructure to take down a real briefing run.
 */

export interface TimingRecord {
  briefingId: string;
  userId: string;
  stepKey: string;
  startedAt: number; // Date.now() value
  finishedAt?: number; // defaults to Date.now() at write time
  itemsProcessed?: number | null;
  modelUsed?: string | null;
  metadata?: Record<string, unknown> | null;
  /** If provided, UPDATE this existing row instead of INSERTing a new one. */
  timingId?: string;
}

/**
 * Write a tombstone row at step entry. Returns the row ID so callers can
 * pass it to `recordTiming` for the completion UPDATE. If the write fails,
 * returns null — callers fall back to the legacy INSERT path gracefully.
 */
export async function startTiming(
  db: D1Database,
  record: Pick<TimingRecord, "briefingId" | "userId" | "stepKey" | "startedAt">,
): Promise<string | null> {
  const id = genId("briefingTiming");
  try {
    await db
      .prepare(
        `INSERT INTO briefing_timings
         (id, briefing_id, user_id, step_key, started_at, finished_at,
          duration_ms, items_processed, model_used, metadata, created_at)
         VALUES (?, ?, ?, ?, ?, '', 0, NULL, NULL, NULL, datetime('now'))`,
      )
      .bind(id, record.briefingId, record.userId, record.stepKey, new Date(record.startedAt).toISOString())
      .run();
    return id;
  } catch (err) {
    console.error("[timing] failed to start:", record.stepKey, err);
    return null;
  }
}

export async function recordTiming(db: D1Database, record: TimingRecord): Promise<void> {
  const finishedAt = record.finishedAt ?? Date.now();
  const durationMs = Math.max(0, finishedAt - record.startedAt);
  try {
    if (record.timingId) {
      await db
        .prepare(
          `UPDATE briefing_timings
           SET finished_at = ?, duration_ms = ?, items_processed = ?,
               model_used = ?, metadata = ?
           WHERE id = ?`,
        )
        .bind(
          new Date(finishedAt).toISOString(),
          durationMs,
          record.itemsProcessed ?? null,
          record.modelUsed ?? null,
          record.metadata ? JSON.stringify(record.metadata) : null,
          record.timingId,
        )
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO briefing_timings
           (id, briefing_id, user_id, step_key, started_at, finished_at,
            duration_ms, items_processed, model_used, metadata, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
        )
        .bind(
          genId("briefingTiming"),
          record.briefingId,
          record.userId,
          record.stepKey,
          new Date(record.startedAt).toISOString(),
          new Date(finishedAt).toISOString(),
          durationMs,
          record.itemsProcessed ?? null,
          record.modelUsed ?? null,
          record.metadata ? JSON.stringify(record.metadata) : null,
        )
        .run();
    }
  } catch (err) {
    console.error("[timing] failed to record:", record.stepKey, err);
  }
}

/**
 * Convenience wrapper: time an async block and record on success or failure.
 */
export async function measureStep<T>(
  db: D1Database,
  briefingId: string,
  userId: string,
  stepKey: string,
  fn: () => Promise<T>,
  meta?: { modelUsed?: string; metadata?: Record<string, unknown> },
): Promise<{ result: T | null; itemsProcessed: number | null; ok: boolean }> {
  const startedAt = Date.now();
  try {
    const result = await fn();
    const itemsProcessed = inferItemCount(result);
    await recordTiming(db, {
      briefingId,
      userId,
      stepKey,
      startedAt,
      itemsProcessed,
      modelUsed: meta?.modelUsed ?? null,
      metadata: meta?.metadata ?? null,
    });
    return { result, itemsProcessed, ok: true };
  } catch (err) {
    await recordTiming(db, {
      briefingId,
      userId,
      stepKey,
      startedAt,
      itemsProcessed: null,
      modelUsed: meta?.modelUsed ?? null,
      metadata: { ...(meta?.metadata ?? {}), error: String(err) },
    });
    throw err;
  }
}

function inferItemCount(value: unknown): number | null {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.concepts)) return obj.concepts.length;
    if (Array.isArray(obj.items)) return obj.items.length;
    if (Array.isArray(obj.results)) return obj.results.length;
  }
  return null;
}
