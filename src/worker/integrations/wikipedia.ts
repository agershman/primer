// Public topics only. Construct every reference URL here from an article title
// or revision returned by the source. Never accept a URL from a model or note.
const wiki = "https://en.wikipedia.org";
const headers = { "User-Agent": "PrimerReader/1.0 (https://github.com/agershman/primer)" };
export type Evidence = { title: string; url: string; excerpt: string };
async function reference(title: string): Promise<Evidence | null> {
  const path = encodeURIComponent(title.replaceAll(" ", "_"));
  const res = await fetch(wiki + "/api/rest_v1/page/summary/" + path, {
    headers,
    signal: AbortSignal.timeout(7000),
    redirect: "error",
  });
  if (!res.ok) return null;
  const data = await res.json<{ title?: string; type?: string; extract?: string; revision?: string }>();
  if (data.type === "disambiguation" || !data.title || !data.extract || data.extract.length < 110) return null;
  const rev = String(data.revision ?? "");
  return {
    title: data.title,
    excerpt: data.extract.slice(0, 3600),
    url: /^\d+$/.test(rev)
      ? wiki + "/w/index.php?oldid=" + rev
      : wiki + "/wiki/" + encodeURIComponent(data.title.replaceAll(" ", "_")),
  };
}

export async function findEvidence(topics: string[]) {
  const docs = await Promise.all(topics.map((t) => reference(t).catch(() => null)));
  const usable = docs.filter((d): d is Evidence => !!d);
  if (usable.length) return usable;
  // Fallback for redirects, ambiguous titles, and unavailable summary endpoints.
  const query = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    generator: "search",
    gsrsearch: topics[0],
    gsrlimit: "3",
    prop: "extracts",
    explaintext: "1",
    exintro: "1",
    exlimit: "3",
  });
  const res = await fetch(wiki + "/w/api.php?" + query, {
    headers,
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!res.ok) return [];
  const data = await res.json<{ query?: { pages?: Array<{ title: string; extract?: string }> } }>();
  return (data.query?.pages ?? [])
    .filter((p) => p.extract && p.extract.length > 110)
    .map((p) => ({
      title: p.title,
      excerpt: (p.extract ?? "").slice(0, 3000),
      url: wiki + "/wiki/" + encodeURIComponent(p.title.replaceAll(" ", "_")),
    }));
}
