import type { ReaderUsage } from "../../shared/reader-sources.js";
import type { Env } from "../types.js";
import { genId } from "./queries.js";

export const readerMonthlyMaximum = 20;
// Conservative daily estimate at $0.011 per thousand neurons. Count held
// requests, narration and imports alongside writing and artwork.
export const dailyNeuronLimit = 9000;
const neuronMicros = 11;
export const dailyResearchLimit = 10;
const dailyNarrations = 10;
const micros = 1_000_000;

type ReaderOperation =
  | "reader_topics"
  | "reader_write"
  | "reader_prose"
  | "reader_check"
  | "reader_plate"
  | "reader_image"
  | "reader_transcription"
  | "reader_document";
export type Charge = { costUsd: number; model: string } & (
  | { operation: ReaderOperation }
  | { operation: "reader_audio"; characters: number; speaker: string | null }
);

export async function readerUsage(db: D1Database, userId: string, canManage: boolean): Promise<ReaderUsage> {
  const row = await db
    .prepare(`SELECT reader_ai_paused AS paused,
      MAX(0, MIN(COALESCE(budget_cap_monthly, 0), ?2)) AS budget,
      COALESCE(SUM(estimated_cost_usd),0) AS estimated,
      COALESCE(SUM(CASE WHEN reader_hold=1 THEN estimated_cost_usd ELSE 0 END),0) AS held,
      (SELECT COUNT(*) FROM reading_requests WHERE user_id=?1 AND day=date('now')) AS research,
      (SELECT COUNT(*) FROM reading_requests WHERE user_id=?1 AND day=date('now') AND status='failed') AS failed,
      strftime('%Y-%m-%dT00:00:00Z','now','+1 day') AS resetsAt,
      MAX(CASE WHEN e.created_at >= date('now') AND e.operation GLOB 'reader_*_quota' THEN 1 ELSE 0 END) AS denied,
      COALESCE(SUM(CASE WHEN e.created_at >= date('now') AND e.operation LIKE 'reader_%'
        THEN ROUND(e.estimated_cost_usd*1000000) ELSE 0 END),0) AS daily,
      COUNT(CASE WHEN operation='reader_audio' AND e.created_at >= date('now') THEN 1 END) AS narrations
    FROM user_settings s LEFT JOIN usage_events e ON e.user_id=s.user_id
      AND e.created_at >= datetime('now','start of month')
    WHERE s.user_id=?1 GROUP BY s.user_id`)
    .bind(userId, readerMonthlyMaximum)
    .first<{
      paused: number;
      budget: number;
      daily: number;
      estimated: number;
      held: number;
      research: number;
      failed: number;
      resetsAt: string;
      denied: number;
      narrations: number;
    }>();
  if (!row) throw Error("Missing reader budget");
  return {
    canManage,
    paused: !!row.paused,
    limit: row.budget,
    maximum: readerMonthlyMaximum,
    neurons: Math.ceil(row.daily / neuronMicros),
    neuronLimit: dailyNeuronLimit,
    estimated: row.estimated,
    held: row.held,
    research: row.research,
    researchFailed: row.failed,
    cloudflareLimited: !!row.denied,
    resetsAt: row.resetsAt,
    researchLimit: dailyResearchLimit,
    narrations: row.narrations,
    narrationLimit: dailyNarrations,
  };
}

export async function setReaderPause(db: D1Database, userId: string, paused: boolean) {
  await db
    .prepare("UPDATE user_settings SET reader_ai_paused=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?")
    .bind(Number(paused), userId)
    .run();
}

// D1 serializes writes. This single statement re-reads the pause, monthly spend and
// daily narration count at admission. An earlier request's hold is already in the sum.
// Use integer microdollars to compare costs, retaining the existing USD event ledger.
export async function reserveReaderCall(env: Env, userId: string, charge: Charge) {
  if (!env.AI || env.ENABLE_READER_AI !== "true") return null;
  const db = env.DB;
  const amount = Math.ceil(charge.costUsd * micros);
  if (!Number.isSafeInteger(amount) || amount <= 0) throw Error("Invalid reader cost");
  const id = genId("tokenUsage");
  const voice = charge.operation === "reader_audio";
  const result = await db
    .prepare(`INSERT INTO usage_events
    (id,user_id,operation,provider,model,modality,audio_chars,voice,estimated_cost_usd,reader_hold)
    SELECT ?1, s.user_id, ?3, ?4, ?5, ?6, ?7, ?8, ?9/1000000.0, ?10
      FROM user_settings s
      WHERE s.user_id=?2 AND s.reader_ai_paused=0
        AND NOT EXISTS (SELECT 1 FROM usage_events WHERE user_id=s.user_id
          AND created_at>=date('now') AND operation GLOB 'reader_*_quota')
        AND ?9 + (SELECT COALESCE(SUM(ROUND(estimated_cost_usd*1000000)),0)
          FROM usage_events WHERE user_id=s.user_id AND created_at>=datetime('now','start of month'))
          <= ROUND(MIN(s.budget_cap_monthly, ?11)*1000000)
        AND ?9 + (SELECT COALESCE(SUM(ROUND(estimated_cost_usd*1000000)),0)
          FROM usage_events WHERE user_id=s.user_id AND operation LIKE 'reader_%' AND created_at>=date('now')) <= ?13
        AND (?3 <> 'reader_audio' OR (SELECT COUNT(*) FROM usage_events
          WHERE user_id=s.user_id AND operation='reader_audio' AND created_at>=date('now')) < ?12)`)
    .bind(
      id,
      userId,
      charge.operation,
      voice ? "cloudflare" : "workers-ai",
      charge.model,
      voice || charge.operation === "reader_transcription" ? "tts" : "text",
      voice ? charge.characters : 0,
      voice ? charge.speaker : null,
      amount,
      voice ? 0 : 1,
      readerMonthlyMaximum,
      dailyNarrations,
      dailyNeuronLimit * neuronMicros,
    )
    .run();
  if (result.meta.changes !== 1) return null;
  // Narration is charged by the known text length before streaming starts.
  // For variable charges, replace the same row once. Timeouts, missing meters
  // or a failed settlement leave the original estimate in force for the month.
  return {
    // Only an explicit free-allocation refusal means no inference ran. Keep
    // the original stage in the tag. An old request never blocks the next day.
    async recordQuotaRefusal() {
      await db
        .prepare(`UPDATE usage_events SET estimated_cost_usd=0,reader_hold=0,operation=operation || '_quota'
          WHERE user_id=? AND id=? AND reader_hold=1`)
        .bind(userId, id)
        .run();
    },
    async settle(costUsd: number, usage?: { inputTokens: number; outputTokens: number }) {
      const actual = Math.ceil(costUsd * micros);
      if (!Number.isSafeInteger(actual) || actual < 0 || (actual === 0 && charge.operation !== "reader_document"))
        return;
      await db
        .prepare(`UPDATE usage_events SET estimated_cost_usd=?,input_tokens=?,output_tokens=?,reader_hold=0
        WHERE user_id=? AND id=? AND reader_hold=1`)
        .bind(actual / micros, usage?.inputTokens ?? 0, usage?.outputTokens ?? 0, userId, id)
        .run();
    },
  };
}

export type Reservation = NonNullable<Awaited<ReturnType<typeof reserveReaderCall>>>;
