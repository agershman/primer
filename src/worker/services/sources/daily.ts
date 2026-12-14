import type { Discovery, Excerpt, ReadingSource } from "../../../shared/reader-sources.js";
import { saveWatch, watches, watchOwners } from "../../db/reader-sources.js";
import { readShelf } from "../../db/reading.js";
import type { Env, UserContext } from "../../types.js";
import { loadUserSettingsFromDb } from "../../util/load-user-settings.js";
import { listSources, previewSource } from "../reader-sources.js";
import { seal, unseal } from "./vault.js";

// Refresh never writes the reader's shelf or sends anything to an AI model.
// Snapshot only the leading excerpt, with an upper bound on outbound calls.
export async function refreshDaily(env: Env) {
  if (!env.READER_VAULT_KEY) return;
  for (const { id, email } of await watchOwners(env.DB)) {
    if (env.ALLOWED_EMAILS?.trim().toLowerCase() !== email.toLowerCase()) continue;
    if ((await readShelf(env.DB, id)).state.audience === "young") continue;
    const settings = await loadUserSettingsFromDb(env.DB, id);
    if (!settings) continue;
    const user = { userId: id, email, isAdmin: true, settings };
    await refreshWatches(env, user, false);
  }
}

export async function refreshWatches(
  env: Env,
  user: Pick<UserContext, "email" | "isAdmin" | "userId" | "settings">,
  force: boolean,
) {
  if (!user.isAdmin || !env.READER_VAULT_KEY) return;
  const id = user.userId;
  const list = await listSources(env, user);
  for (const watch of await watches(env.DB, id)) {
    const source = list.sources.find((s) => s.enabled && s.id === watch.source_id);
    if (
      !source ||
      source.kind === "connection" ||
      (!force && watch.checked_at?.slice(0, 10) === new Date().toISOString().slice(0, 10))
    )
      continue;
    let snapshot = null;
    try {
      const items = await previewSource(env, user, source.id);
      if (items) snapshot = await seal(env, "daily:" + id + ":" + watch.generation, items.slice(0, 1));
    } catch {
      /* Isolate unavailable publishers. Never log private URLs. */
    }
    await saveWatch(env.DB, id, watch, snapshot);
  }
}

export async function dailyPicks(
  env: Env,
  user: Pick<UserContext, "userId" | "email" | "isAdmin" | "settings">,
  options: { checkedOn?: string; following?: ReadingSource[] } = {},
): Promise<Discovery[]> {
  if (!user.isAdmin || !env.READER_VAULT_KEY) return [];
  const rows = (await watches(env.DB, user.userId)).filter(
    (w) =>
      w.snapshot &&
      w.checked_at &&
      (!options.checkedOn || w.checked_at.slice(0, 10) === options.checkedOn) &&
      Date.parse(w.checked_at.replace(" ", "T") + "Z") > Date.now() - 36 * 3600000,
  );
  if (!rows.length) return [];
  const sources = options.following ?? (await listSources(env, user)).sources;
  const items: Discovery[] = [];
  for (const row of rows) {
    const source = sources.find((s) => s.id === row.source_id && s.enabled && s.daily);
    if (!source || !row.snapshot) continue;
    try {
      const [entry] = await unseal<Excerpt[]>(env, "daily:" + user.userId + ":" + row.generation, row.snapshot);
      if (entry) items.push({ ...entry, publication: source.label, id: source.id });
    } catch {
      /* A rotated key must not prevent the shelf from opening. */
    }
  }
  return items;
}
