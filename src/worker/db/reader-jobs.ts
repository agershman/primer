import type { ResearchStatus } from "../../shared/reading-schemas.js";
import { readLesson } from "./reading.js";

export async function expireJobs(db: D1Database, userId: string) {
  await db.batch([
    db
      .prepare(
        "UPDATE reader_jobs SET request=NULL, stage='failed', error='Research was interrupted. Check Trails before trying again.' WHERE user_id=? AND request IS NOT NULL AND created_at<datetime('now','-15 minutes')",
      )
      .bind(userId),
    db.prepare("DELETE FROM reader_jobs WHERE user_id=? AND created_at<datetime('now','-2 days')").bind(userId),
  ]);
}
export async function activeJob(db: D1Database, userId: string) {
  return (
    await db
      .prepare(
        "SELECT id FROM reader_jobs WHERE user_id=? AND request IS NOT NULL AND created_at>=datetime('now','-15 minutes')",
      )
      .bind(userId)
      .first<{ id: string }>()
  )?.id;
}
export async function startJob(db: D1Database, userId: string, id: string, request: string) {
  await expireJobs(db, userId);
  const row = await db
    .prepare("INSERT OR IGNORE INTO reader_jobs(user_id,id,request,stage) VALUES (?,?,?,'queued')")
    .bind(userId, id, request)
    .run();
  return row.meta.changes === 1;
}
export async function stageJob(db: D1Database, userId: string, id: string, stage: string) {
  const changed = await db
    .prepare("UPDATE reader_jobs SET stage=? WHERE user_id=? AND id=? AND request IS NOT NULL")
    .bind(stage, userId, id)
    .run();
  if (!changed.meta.changes) throw Error("Inactive request");
}
export async function endJob(
  db: D1Database,
  userId: string,
  id: string,
  result: { lessonId: string } | { error: string },
) {
  const ok = "lessonId" in result;
  await db
    .prepare(
      "UPDATE reader_jobs SET request=NULL,stage=?,lesson_id=?,error=? WHERE user_id=? AND id=? AND request IS NOT NULL",
    )
    .bind(ok ? "ready" : "failed", ok ? result.lessonId : null, ok ? null : result.error, userId, id)
    .run();
}
export async function jobStatus(db: D1Database, userId: string, id: string): Promise<ResearchStatus> {
  const row = await db
    .prepare(
      "SELECT stage,lesson_id,error,created_at<datetime('now','-15 minutes') AS expired FROM reader_jobs WHERE user_id=? AND id=?",
    )
    .bind(userId, id)
    .first<{ stage: string; lesson_id: string | null; error: string | null; expired: number }>();
  if (row?.lesson_id) {
    const lesson = await readLesson(db, userId, row.lesson_id);
    return lesson ? { lesson } : { error: "That lesson was cleared." };
  }
  if (!row || row.expired || row.error)
    return { error: row?.error ?? "This request has ended. Check Trails for your lesson." };
  return { job: id, stage: row.stage };
}
