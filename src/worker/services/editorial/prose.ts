import { proseWords } from "../../../shared/learning.js";

type Passage = { number: number; title: string; excerpt: string };

// A secondary article about a related subject can pull a companion off topic.
// Narrow only when one passage clearly covers the question. Keep the original
// numbers for review and send headings instead of unchecked draft claims.
export function companionBrief(title: string, question: string, outline: string, passages: Passage[]) {
  const normalize = (s: string) => " " + (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ") + " ";
  const subject = normalize(title);
  const words = normalize(question).trim().split(" ");
  const shared = words.slice(1).flatMap((word, i) => {
    const phrase = " " + words[i] + " " + word + " ";
    return word.length >= 4 && words[i].length >= 4 && subject.includes(phrase) ? [phrase] : [];
  });
  const direct = passages.filter((p) => {
    const text = normalize(p.title + " " + p.excerpt);
    return shared.some((phrase) => text.includes(phrase));
  });
  const selected = direct.length ? direct : passages;
  const headings = outline
    .split(/^## /m)
    .filter((part) => selected.some((p) => part.includes("[" + p.number + "]")))
    .map((part) => part.split("\n")[0]);
  return { outline: headings, passages: selected };
}

// Drop boilerplate repeated by the writer, preserving complete paragraphs and
// keeping every citation with its claim. Run the audit on the retained text.
function phrases(paragraph: string) {
  const words =
    paragraph
      .toLowerCase()
      .replace(/\[\d+\]/g, "")
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.slice(3).map((_, i) => words.slice(i, i + 4).join(" ")));
}
function repeated(grams: Set<string>, earlier: Set<string>[]) {
  if (grams.size < 6) return false;
  return earlier.some((prev) => {
    let matches = 0;
    for (const part of grams) if (prev.has(part)) matches++;
    return matches / grams.size > 0.52;
  });
}
export function editProse(text: string, parent?: string) {
  const seen = (parent ?? "").split(/\n+/).map(phrases);
  const paragraphs: string[] = [];
  let heading = "";
  let words = 0;
  for (const line of text.split(/\n+/)) {
    const part = line
      .trim()
      .replaceAll("**", "")
      .replace(/\[(\d+(?:,\s*\d+)+)\]/g, (_, nums: string) => "[" + nums.replace(/,\s*/g, "][") + "]");
    if (!part) continue;
    if (/^(?:#+\s*)?(?:references|bibliography|sources):?$/i.test(part)) break;
    if (/^#{1,4}\s/.test(part)) {
      heading = part;
      continue;
    }
    const grams = phrases(part);
    if (repeated(grams, seen)) continue;
    const size = proseWords(part);
    if (words && words + size > (parent ? 2100 : 950)) break;
    if (heading) paragraphs.push(heading);
    paragraphs.push(part);
    heading = "";
    words += size;
    seen.push(grams);
  }
  return paragraphs.join("\n\n");
}
