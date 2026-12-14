import { expect, it } from "vitest";
import { editProse } from "../../src/worker/services/editorial/prose";
import { attribute, hasAnchor } from "../../src/worker/services/editorial/citations";

const detail = "The first photograph showed a narrow band of light across the plate.";
const evidence = [
  { title: "Light", excerpt: detail, url: "https://example.org/light" },
  { title: "Unrelated", excerpt: "A report on a river and a bridge.", url: "https://example.org/river" },
  { title: "Lens", excerpt: "The lens was also changed halfway through the trial.", url: "https://example.org/lens" },
];
it("drops repeated paragraphs and orphaned headings before the audit", () => {
  expect(editProse("## Light\n" + detail + " [1, 3]\n## Repetition\n" + detail + " [1]")).toBe(
    "## Light\n\n" + detail + " [1][3]",
  );
  expect(editProse("## Deep dive\n" + detail + " [1]", detail)).toBe("");
});
it("keeps the original source attribution after review reorders or discards a document", () => {
  const mapped = attribute("First [1], then [3].", evidence, [3, 1]);
  expect(mapped?.body).toBe("First [2], then [1].");
  expect(mapped?.sources.map((s) => s.url)).toEqual([evidence[2].url, evidence[0].url]);
  expect(attribute("This document was dropped [2].", evidence, [3, 1])).toBeUndefined();
  expect(hasAnchor("showed a narrow band of light", evidence, [1])).toBe(true);
  expect(hasAnchor("showed a narrow streak of light", evidence, [1])).toBe(false);
  expect(hasAnchor("showed a narrow band of light", evidence, [2])).toBe(false);
});
