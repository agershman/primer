import { proseWords } from "../../../shared/learning.js";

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
