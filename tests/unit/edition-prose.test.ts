import { expect, it } from "vitest";
import { companionBrief, editProse } from "../../src/worker/services/editorial/prose";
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
  expect(editProse(detail + " [1]\nReferences:\n[1]\n[2]")).toBe(detail + " [1]");
});

it("follows an exact shared phrase without renumbering passages or leaking outline claims", () => {
  const passages = [
    { number: 1, title: "Tackle", excerpt: "Defensive strategy" },
    { number: 2, title: "Blocking", excerpt: "How zone blocking works." },
  ];
  const outline = "## Positions\nUnverified statement [1]\n## Assignments\nUnverified statement [2]";
  expect(companionBrief("Zone blocking?", "How does zone blocking change?", outline, passages)).toEqual({
    outline: ["Assignments"],
    passages: [passages[1]],
  });
  expect(companionBrief("What changes?", "How do the two roles differ?", outline, passages)).toEqual({
    outline: ["Positions", "Assignments"],
    passages,
  });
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
