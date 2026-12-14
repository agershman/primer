import { fetchWithoutRedirects } from "./fixed-fetch.js";

// Public topics only. Construct every reference URL here from an article title
// or revision returned by the source. Never accept a URL from a model or note.
const wiki = "https://en.wikipedia.org";
const headers = { "User-Agent": "PrimerReader/1.0 (https://github.com/agershman/primer)" };
export type Evidence = { publisher?: string; title: string; url: string; excerpt: string };
type Article = { title?: string; type?: string; extract?: string; revision?: string; lastrevid?: number };

function evidence(data: Article): Evidence | null {
  if (data.type === "disambiguation" || !data.title || !data.extract || data.extract.length < 110) return null;
  const rev = String(data.revision ?? data.lastrevid ?? "");
  return {
    title: data.title,
    excerpt: data.extract.slice(0, 3600),
    url: /^\d+$/.test(rev)
      ? wiki + "/w/index.php?oldid=" + rev
      : wiki + "/wiki/" + encodeURIComponent(data.title.replaceAll(" ", "_")),
  };
}

async function get<T>(path: string) {
  const res = await fetchWithoutRedirects(wiki + path, { headers, signal: AbortSignal.timeout(7000) });
  if (res.status === 404) return null;
  if (!res.ok) throw Error("Reference service unavailable");
  return res.json<T>();
}
async function reference(title: string) {
  const path = encodeURIComponent(title.replaceAll(" ", "_"));
  const article = await get<Article>("/api/rest_v1/page/summary/" + path);
  return article && evidence(article);
}

async function query(params: Record<string, string>) {
  const search = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    prop: "extracts|info",
    explaintext: "1",
    exintro: "1",
    exlimit: "3",
    ...params,
  });
  const result = await get<{ query?: { pages?: Article[] }; error?: unknown }>("/w/api.php?" + search);
  if (result?.error) throw Error("Reference lookup failed");
  return (result?.query?.pages ?? [])
    .map(evidence)
    .filter((d) => d !== null)
    .slice(0, 3);
}

export async function findEvidence(topics: string[]) {
  const docs = await Promise.all(topics.map((t) => reference(t).catch(() => null)));
  const usable = docs.filter((d): d is Evidence => !!d);
  if (usable.length) {
    const missing = topics.filter((_, i) => !docs[i]);
    if (!missing.length) return usable;
    const extra = await query({
      titles: missing.flatMap((t) => [t, t[0] + t.slice(1).toLowerCase()]).join("|"),
      redirects: "1",
    }).catch(() => []);
    return [...usable, ...extra].filter((page, i, all) => all.findIndex((it) => it.url === page.url) === i).slice(0, 3);
  }
  // Resolve redirects inside Wikipedia's API, never by following an HTTP
  // redirect. Search only an approved title if exact lookup misses.
  const exact = await query({ titles: topics.join("|"), redirects: "1" }).catch(() => []);
  if (exact.length) return exact;
  return query({ generator: "search", gsrsearch: topics[0], gsrlimit: "3" });
}
