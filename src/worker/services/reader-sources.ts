import { type Excerpt, isSourceLink, type SourceList } from "../../shared/reader-sources.js";
import { account, accounts, watches } from "../db/reader-sources.js";
import { listSourceInstances } from "../db/source-instance-queries.js";
import { boundedText } from "../integrations/bounded-text.js";
import { type FeedItem, parseFeed } from "../integrations/feeds.js";
import { fetchWithoutRedirects } from "../integrations/fixed-fetch.js";
import type { LLMClient } from "../integrations/llm/types.js";
import { type AccountInput, accountExcerpts } from "../integrations/reader-accounts.js";
import { sourceRegistry, type WorkContextItem } from "../sources/index.js";
import type { Env, UserContext } from "../types.js";
import { unseal } from "./sources/vault.js";

// Providers are shared with older jobs that can analyze source material.
// A preview must never be able to send it to a model, even by accident.
function noInference(): never {
  throw Error("Model calls are disabled for previews");
}
const previewClient: LLMClient = { createMessage: noInference, streamMessage: noInference, generateJson: noInference };
const maxExcerpts = 6;
type SourceUser = Pick<UserContext, "userId" | "email" | "settings" | "isAdmin">;

export async function listSources(env: Env, user: SourceUser): Promise<SourceList> {
  if (!user.isAdmin) return { canManage: false, sources: [] };
  const enabledIds: string[] = user.settings.enabledSourceIds ?? [];
  const [publications, linked, following] = await Promise.all([
    listSourceInstances(env.DB),
    accounts(env.DB, user.userId),
    watches(env.DB, user.userId),
  ]);
  function schedule(id: string) {
    const row = following.find((w) => w.source_id === id);
    return row ? { daily: true, failed: !!row.failed } : {};
  }
  return {
    canManage: true,
    ...(env.READER_VAULT_KEY ? { accountsEnabled: true } : {}),
    sources: [
      ...linked.map((row) => ({ ...row, ...schedule(row.id) })),
      ...publications.map(({ id, label, enabled }) => ({
        id,
        label,
        enabled,
        ...schedule(id),
        kind: "publication" as const,
      })),
      ...sourceRegistry
        .getSingletons(env)
        .map(({ id, name }) => ({ id, label: name, enabled: enabledIds.includes(id), kind: "connection" as const })),
    ],
  };
}

// Only fetch the saved publication. Never request article links, follow redirects,
// forward cookies or send the reader's interests to a publisher.
async function readPublication(url: string) {
  if (!isSourceLink(url)) throw Error("Invalid publication address");
  const res = await fetchWithoutRedirects(url, {
    signal: AbortSignal.timeout(7000),
    headers: { Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" },
  });
  return parseFeed(await boundedText(res), "rss", maxExcerpts);
}

function plain(raw = "", limit = 3500) {
  return raw
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|\s+/g, " ")
    .trim()
    .slice(0, limit);
}
function excerpt(item: WorkContextItem | FeedItem): Excerpt {
  const title = plain(item.title, 200) || "Untitled passage";
  const body = plain("source" in item ? item.summary : item.description);
  return {
    title,
    text: [title, body].filter(Boolean).join("\n\n"),
    url: item.url && isSourceLink(item.url) ? item.url : undefined,
  };
}

export async function previewSource(env: Env, user: SourceUser, id: string): Promise<Excerpt[] | null> {
  if (id.startsWith("acc-")) {
    const row = await account(env.DB, user.userId, id);
    if (!row) return null;
    const input = await unseal<AccountInput>(env, "account:" + user.userId + ":" + row.id, row.secret);
    return (await accountExcerpts(input)).slice(0, maxExcerpts);
  }
  const row = (await listSourceInstances(env.DB)).find((feed) => feed.id === id);
  if (row && !row.enabled) return null;
  if (row?.kind === "rss") return (await readPublication(row.url ?? "")).map(excerpt);
  const provider = row
    ? sourceRegistry.getMultiInstance(env).find((p) => p.id === row.kind)
    : sourceRegistry.getSingletons(env).find((p) => p.id === id);
  const enabled: string[] = user.settings.enabledSourceIds ?? [];
  if (!provider || (!row && !enabled.includes(id))) return null;
  const result = await provider.fetch({
    env,
    db: env.DB,
    userId: user.userId,
    userEmail: user.email,
    userSettings: user.settings,
    sourceConfig: user.settings.signalSurfaceMap ?? {},
    llm: previewClient,
    previewOnly: true,
    instanceRow: row ? { ...row, config: { ...row.config, limit: maxExcerpts } } : undefined,
  });
  if (result.error) throw Error("Source unavailable");
  return result.items.slice(0, maxExcerpts).map(excerpt);
}
