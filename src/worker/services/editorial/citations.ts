import type { Lesson } from "../../../shared/reading.js";
import type { Evidence } from "../../integrations/wikipedia.js";

// Citation numbers are meaningful only within this one research request.
// Re-index them against the exact set retained by the independent review.
export function attribute(body: string, evidence: Evidence[], reviewed: number[], source?: Lesson["sources"][number]) {
  const included = [...new Set(reviewed)];
  if (included.some((n) => !Number.isInteger(n) || n < 1 || n > evidence.length)) return;
  let valid = true;
  const mapped = body.replace(/\[(\d+)\]/g, (_, n) => {
    const index = included.indexOf(Number(n));
    if (index === -1) valid = false;
    return "[" + (index + 1) + "]";
  });
  if (!valid || /https?:\/\//i.test(mapped)) return;
  const sources = included.flatMap((n) => {
    const doc = evidence[n - 1];
    if (!doc.url) return source ? [source] : [];
    return [{ label: (doc.publisher ?? "Wikipedia") + " · " + doc.title, url: doc.url }];
  });
  return { body: mapped, sources };
}

// A matching phrase is an additional check on provenance. It cannot
// establish whether the reviewer interpreted the passage correctly.
export function hasAnchor(quote: string | undefined, evidence: Evidence[], sources: number[]) {
  const normalize = (v: string) =>
    v
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const words = normalize(quote ?? "");
  if (words.length < 18 || words.split(" ").length < 4) return false;
  return sources.some(
    (n) => evidence[n - 1] && (" " + normalize(evidence[n - 1].excerpt) + " ").includes(" " + words + " "),
  );
}

// Give the reviewer literal snippets to select from. Models often modernize
// punctuation or paraphrase even when asked to quote a passage verbatim.
export function anchorChoices(body: string, docs: Evidence[], cited: number[]) {
  const tokens = new Set(body.toLowerCase().match(/[\p{L}\p{N}]{5,}/gu) ?? []);
  function score(s: string) {
    return new Set((s.toLowerCase().match(/[\p{L}\p{N}]{5,}/gu) ?? []).filter((w) => tokens.has(w))).size;
  }
  return docs.flatMap((doc, i) => {
    if (cited.length && !cited.includes(i + 1)) return [];
    return doc.excerpt
      .split(/(?<=[.?!])\s+|\n/u)
      .map((s) => s.trim().split(/\s+/).slice(0, 11).join(" "))
      .filter((s) => s.length > 23 && s.split(" ").length >= 5)
      .sort((a, b) => score(b) - score(a))
      .slice(0, 3)
      .map((quote) => ({ source: i + 1, quote }));
  });
}
