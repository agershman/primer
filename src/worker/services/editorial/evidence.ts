import { boundedText } from "../../integrations/bounded-text.js";
import { fetchWithoutRedirects } from "../../integrations/fixed-fetch.js";
import { type Evidence, findEvidence } from "../../integrations/wikipedia.js";

// Scholarly searches receive only validated public titles. Never fetch a
// model-supplied link. Prefer studies with abstracts and permanent IDs.
async function studies(term: string): Promise<Evidence[]> {
  const url = new URL("https://www.ebi.ac.uk/europepmc/webservices/rest/search");
  url.search = new URLSearchParams({
    query: `TITLE_ABS:"${term}" AND HAS_ABSTRACT:Y AND SRC:MED`,
    format: "json",
    resultType: "core",
    pageSize: "3",
  }).toString();
  const response = await fetchWithoutRedirects(url.href, { signal: AbortSignal.timeout(6000) });
  if (!response.ok) return [];
  const data = await response.json<{
    resultList?: { result?: { pmid: string; title: string; abstractText: string; pubYear: string }[] };
  }>();
  return (data.resultList?.result ?? [])
    .filter((p) => /^\d+$/.test(p.pmid) && p.title && p.abstractText?.length > 300)
    .slice(0, 2)
    .map((p) => ({
      title: p.title.slice(0, 200) + " (" + p.pubYear + ")",
      publisher: "PubMed",
      url: "https://pubmed.ncbi.nlm.nih.gov/" + p.pmid + "/",
      excerpt: p.abstractText.replace(/<[^>]*>/g, " ").slice(0, 2600),
    }));
}

// Use full article sections when available, keeping the text and revision
// from the same API response. A failed supplement leaves the summary intact.
async function sections(pages: Evidence[], focus: string) {
  if (!pages.length) return pages;
  return Promise.all(
    pages.map(async (page) => {
      try {
        const query = new URLSearchParams({
          action: "query",
          format: "json",
          formatversion: "2",
          prop: "extracts|info",
          explaintext: "1",
          exlimit: "1",
          titles: page.title,
        });
        const res = await fetchWithoutRedirects("https://en.wikipedia.org/w/api.php?" + query, {
          signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) return page;
        const result = JSON.parse(await boundedText(res, 400000)) as {
          query?: { pages?: { title: string; lastrevid: number; extract?: string }[] };
        };
        const words = [...new Set(focus.toLowerCase().match(/[\p{L}]{5,}/gu))];
        const score = (s: string) => words.filter((w) => s.toLowerCase().includes(w)).length;

        const full = result.query?.pages?.find((p) => p.title === page.title);
        if (!full?.extract || !full.lastrevid || full.extract.length <= page.excerpt.length) return page;
        const parts = full.extract.split(/\n+/).filter((p) => p.length >= 120);
        const [first, ...rest] = parts;
        if (!first) return page;
        const excerpt = [first, ...rest.sort((a, b) => score(b) - score(a))].join("\n").slice(0, 4700);
        return { ...page, excerpt, url: "https://en.wikipedia.org/w/index.php?oldid=" + full.lastrevid };
      } catch {
        return page;
      }
    }),
  );
}
export async function researchEvidence(topics: string[], focus?: string, study?: string) {
  const [wiki, papers] = await Promise.allSettled([
    findEvidence(topics),
    study?.includes(" ") ? studies(study) : Promise.resolve([]),
  ]);
  const research = papers.status === "fulfilled" ? papers.value : [];
  if (wiki.status === "rejected" && !research.length) throw wiki.reason;
  const pages = wiki.status === "fulfilled" ? wiki.value : [];
  const enriched = focus ? await sections(pages, focus).catch(() => pages) : pages;
  return [...enriched, ...research].filter((s, i, all) => all.findIndex((item) => item.url === s.url) === i);
}
