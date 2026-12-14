import type { ReadingSource } from "../../shared/reader-sources.js";
import type { ServiceId } from "../../shared/source-catalog.js";

type Account = { id: string; service: ServiceId; label: string; enabled: number; secret: string };
export async function accounts(db: D1Database, user: string): Promise<ReadingSource[]> {
  const rows = await db
    .prepare("SELECT id,service,label,enabled FROM reader_accounts WHERE user_id=? ORDER BY label")
    .bind(user)
    .all<Omit<Account, "secret">>();
  return rows.results.map((row) => ({ ...row, enabled: !!row.enabled, kind: "account" }));
}
export function account(db: D1Database, user: string, id: string) {
  return db
    .prepare("SELECT * FROM reader_accounts WHERE user_id=? AND id=? AND enabled=1")
    .bind(user, id)
    .first<Account>();
}
export function addAccount(
  db: D1Database,
  user: string,
  id: string,
  service: ServiceId,
  label: string,
  secret: string,
) {
  return db
    .prepare("INSERT INTO reader_accounts(user_id,id,service,label,secret) VALUES(?,?,?,?,?)")
    .bind(user, id, service, label, secret)
    .run();
}
export async function changeAccount(db: D1Database, user: string, id: string, enabled?: boolean) {
  const query =
    enabled === undefined
      ? db.prepare("DELETE FROM reader_accounts WHERE user_id=? AND id=?").bind(user, id)
      : db.prepare("UPDATE reader_accounts SET enabled=? WHERE user_id=? AND id=?").bind(Number(enabled), user, id);
  const [result] = await db.batch([query, removeWatch(db, user, id)]);
  return result.meta.changes > 0;
}
export function removeWatch(db: D1Database, user: string, id: string) {
  return db.prepare("DELETE FROM reader_watches WHERE user_id=? AND source_id=?").bind(user, id);
}
export async function watch(db: D1Database, user: string, id: string) {
  const result = await db
    .prepare(`INSERT OR IGNORE INTO reader_watches(user_id,source_id,generation)
 SELECT ?,?,? WHERE (SELECT COUNT(*) FROM reader_watches WHERE user_id=?)<8`)
    .bind(user, id, crypto.randomUUID(), user)
    .run();
  return !!result.meta.changes;
}
export type Watch = {
  source_id: string;
  generation: string;
  checked_at: string | null;
  failed: number;
  snapshot: string | null;
};
export async function watches(db: D1Database, user: string) {
  const rows = await db.prepare("SELECT * FROM reader_watches WHERE user_id=? LIMIT 8").bind(user).all<Watch>();
  return rows.results;
}
export async function watchOwners(db: D1Database) {
  const rows = await db
    .prepare("SELECT DISTINCT u.id,u.email FROM users u JOIN reader_watches w ON u.id=w.user_id WHERE u.is_admin=1")
    .all<{ id: string; email: string }>();
  return rows.results;
}
export function saveWatch(db: D1Database, user: string, watch: Watch, snapshot: string | null) {
  // A concurrent unsubscribe or replacement must win over a late network response.
  return db
    .prepare(
      "UPDATE reader_watches SET snapshot=?,failed=?,checked_at=CURRENT_TIMESTAMP WHERE user_id=? AND source_id=? AND generation=?",
    )
    .bind(snapshot, Number(!snapshot), user, watch.source_id, watch.generation)
    .run();
}
export async function claimImport(db: D1Database, user: string, day: string) {
  const result = await db
    .prepare(`INSERT INTO reader_imports(user_id,day) VALUES (?,?) ON CONFLICT(user_id,day)
 DO UPDATE SET attempts=attempts+1 WHERE attempts<10`)
    .bind(user, day)
    .run();
  return result.meta.changes > 0;
}
