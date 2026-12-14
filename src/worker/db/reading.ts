// Bind the authenticated user in every query, including idempotency and audio reads.

import { emptyShelf } from "../../shared/reading.js";
import { type Lesson, shelfSchema } from "../../shared/reading-schemas.js";
import { dailyResearchLimit } from "./reader-budget.js";
export function personalOwner(db: D1Database, email: string) {
  return db
    .prepare("SELECT id, email, timezone FROM users WHERE email=? COLLATE NOCASE AND is_admin=1")
    .bind(email)
    .first<{ id: string; email: string; timezone: string | null }>();
}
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
function shelfWrite(db: D1Database, userId: string, revision: number, json: string) {
  return revision === 0
    ? db.prepare("INSERT OR IGNORE INTO reading_shelves (user_id,state) VALUES (?,?)").bind(userId, json)
    : db
        .prepare(
          "UPDATE reading_shelves SET state=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND revision=?",
        )
        .bind(json, userId, revision);
}
export async function saveShelf(db: D1Database, userId: string, revision: number, json: string) {
  return (await shelfWrite(db, userId, revision, json).run()).meta.changes > 0;
}
export async function claimResearch(db: D1Database, userId: string, id: string) {
  const claimed = await db
    .prepare(
      "INSERT OR IGNORE INTO reading_requests(user_id,id,day,status) SELECT ?,?,date('now'),'working' WHERE (SELECT count(*) FROM reading_requests WHERE user_id=? AND day=date('now')) < ?",
    )
    .bind(userId, id, userId, dailyResearchLimit)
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

export async function saveReadingLimit(db: D1Database, userId: string, limit: number) {
  await db
    .prepare("UPDATE user_settings SET budget_cap_monthly=?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?")
    .bind(limit, userId)
    .run();
}

// Update only this connection, keeping changes from other tabs.
export async function setConnection(db: D1Database, userId: string, id: string, enabled: boolean) {
  await db
    .prepare(`UPDATE user_settings SET enabled_source_ids=(
    SELECT json_group_array(value) FROM (
      SELECT value FROM json_each(COALESCE(enabled_source_ids,'[]')) WHERE value<>?
      UNION SELECT ? WHERE ?=1
    )
  ), updated_at=CURRENT_TIMESTAMP WHERE user_id=?`)
    .bind(id, id, Number(enabled), userId)
    .run();
}

// Delete exactly the confirmed IDs, including their saved passage copies.
// Keep research claims, budget holds and usage events so clearing cannot
// reopen a daily allowance or re-run an already claimed morning slot.
export async function clearGeneratedLessons(db: D1Database, userId: string, revision: number, ids: string[]) {
  const { state, revision: stored } = await readShelf(db, userId);
  if (stored !== revision || state.audience === "young" || !ids.length) return null;
  const selection = JSON.stringify(ids);
  const found = await db
    .prepare("SELECT COUNT(*) AS n FROM reading_lessons WHERE user_id=? AND id IN (SELECT value FROM json_each(?))")
    .bind(userId, selection)
    .first<{ n: number }>();
  if (found?.n !== ids.length) return null;
  const removed = new Set(ids);
  const keep = (id: string) => !removed.has(id);
  const next = {
    ...state,
    saved: state.saved.filter(keep),
    muted: state.muted.filter(keep),
    history: Object.fromEntries(Object.entries(state.history).filter(([id]) => keep(id))),
    ...(state.featured && removed.has(state.featured) ? { featured: null, edition: null } : {}),
  };
  // D1 executes a batch as one transaction. Repeat the revision guard on
  // each delete so a concurrently saved shelf wins without losing content.
  const current = "COALESCE((SELECT revision FROM reading_shelves WHERE user_id=?1),0)=?3";
  const [, , write] = await db.batch([
    db
      .prepare(
        `DELETE FROM reading_lessons WHERE user_id=?1 AND id IN (SELECT value FROM json_each(?2)) AND ${current}`,
      )
      .bind(userId, selection, revision),
    db
      .prepare(`DELETE FROM notifications WHERE user_id=?1 AND kind='reading_research'
      AND action_url IN (SELECT '/read/' || value FROM json_each(?2)) AND ${current}`)
      .bind(userId, selection, revision),
    shelfWrite(db, userId, revision, JSON.stringify(next)),
  ]);
  return write.meta.changes ? { revision: revision + 1, state: next } : null;
}

// A companion belongs to its parent. A concurrent clear must not recreate it.
export async function publishDive(
  db: D1Database,
  userId: string,
  requestId: string,
  parent: string,
  dive: NonNullable<Lesson["dive"]>,
) {
  const [result] = await db.batch([
    db
      .prepare(
        "UPDATE reading_lessons SET lesson=json_set(lesson,'$.dive',json(?)) WHERE user_id=? AND id=? AND json_extract(lesson,'$.dive') IS NULL",
      )
      .bind(JSON.stringify(dive), userId, parent),
    db.prepare("UPDATE reading_requests SET status='ready' WHERE user_id=? AND id=?").bind(userId, requestId),
  ]);
  const saved = await readLesson(db, userId, parent);
  if (!result.success || !saved?.dive) throw Error("Lesson removed");
  return saved;
}
