// Bind the authenticated user in every query, including idempotency and audio reads.
import { emptyShelf } from "../../shared/reading.js";
import { type Lesson, shelfSchema } from "../../shared/reading-schemas.js";
export async function readShelf(db: D1Database, userId: string) {
  const row = await db
    .prepare("SELECT revision,state FROM reading_shelves WHERE user_id=?")
    .bind(userId)
    .first<{ state: string; revision: number }>();
  return { revision: row?.revision ?? 0, state: row ? shelfSchema.parse(JSON.parse(row.state)) : emptyShelf };
}

export async function readLessons(db: D1Database, userId: string) {
  const rows = await db
    .prepare("SELECT lesson FROM reading_lessons WHERE user_id=? ORDER BY created_at DESC, rowid DESC LIMIT 500")
    .bind(userId)
    .all<{ lesson: string }>();
  return rows.results.map((row) => JSON.parse(row.lesson) as Lesson);
}
export async function readLesson(db: D1Database, userId: string, id: string) {
  const row = await db
    .prepare("SELECT lesson FROM reading_lessons WHERE user_id=? AND id=?")
    .bind(userId, id)
    .first<{ lesson: string }>();

  return row ? (JSON.parse(row.lesson) as Lesson) : undefined;
}
export async function saveShelf(db: D1Database, userId: string, revision: number, json: string) {
  const result =
    revision === 0
      ? await db.prepare("INSERT OR IGNORE INTO reading_shelves (user_id,state) VALUES (?,?)").bind(userId, json).run()
      : await db
          .prepare(
            "UPDATE reading_shelves SET state=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND revision=?",
          )
          .bind(json, userId, revision)
          .run();
  return result.meta.changes > 0;
}
export async function claimResearch(db: D1Database, userId: string, id: string, day: string) {
  const claimed = await db
    .prepare(
      "INSERT OR IGNORE INTO reading_requests(user_id,id,day,status) SELECT ?,?,?,'working' WHERE (SELECT count(*) FROM reading_requests WHERE user_id=? AND day=?) < 10",
    )
    .bind(userId, id, day, userId, day)
    .run();
  return claimed.meta.changes > 0;
}
export async function publishLesson(db: D1Database, userId: string, lesson: Lesson) {
  const { id } = lesson;
  await db.batch([
    db
      .prepare("INSERT INTO reading_lessons (user_id,id,lesson) VALUES (?,?,?)")
      .bind(userId, id, JSON.stringify(lesson)),
    db.prepare("UPDATE reading_requests SET status='ready' WHERE user_id=? AND id=?").bind(userId, id),
  ]);
}
export async function failResearch(db: D1Database, userId: string, id: string) {
  await db.prepare("UPDATE reading_requests SET status='failed' WHERE user_id=? AND id=?").bind(userId, id).run();
}
