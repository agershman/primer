import { expect, it } from "vitest";
import { collection } from "../../src/shared/collection";
import { editionChoices, passageQuestion, topicQuestion } from "../../src/shared/edition";
import { emptyShelf, type Shelf } from "../../src/shared/reading";
const day = "2026-10-03";
const source = { id: "garden", label: "Garden", enabled: true, kind: "publication" as const };
const discovery = { publication: "Garden", id: source.id, title: "Flowers", text: "Flowers bloom in spring." };
const note: Shelf["notes"][number] = { id: "note", text: "My garden", purpose: "context", added: day, until: day };

it("keeps active notes, new topics and manual connections distinct, even on the first visit", () => {
  const state = {
    ...emptyShelf,
    interests: ["Kites", "Music"],
    notes: [
      note,
      { ...note, id: "expired", until: "2026-10-02" },
      { ...note, id: "private", purpose: "reference" as const },
    ],
  };
  const choices = editionChoices(state, day, [source, { ...source, id: "disabled", enabled: false }], []);
  expect(choices.map((c) => c.id)).toEqual(["note:note", "interest:Music", "interest:Kites", "source:garden"]);
  expect(editionChoices({ ...state, audience: "young" }, day, [source], [discovery])).toEqual(choices);
});
it("ranks fresh excerpts using interests and strips metadata before submission", () => {
  const second = { ...source, id: "second", daily: true };
  const choices = editionChoices(
    { ...emptyShelf, interests: ["Flowers"] },
    day,
    [second, { ...source, daily: true }],
    [{ ...discovery, id: "second", text: "Thunder" }, discovery],
  );
  expect(choices[0]).toEqual({
    kind: "source",
    id: "source:garden",
    label: "Garden",
    source: { ...source, daily: true },
    excerpt: { title: "Flowers", text: discovery.text, url: undefined },
  });
  expect(passageQuestion(discovery.text, ["Railways", "Flowers"])).toContain("Flowers");
  expect(passageQuestion(discovery.text, ["Spring migration"])).not.toContain("migration");
});
it("proposes a new angle for a topic that already has a public lesson", () => {
  const topic = "Maritime history";
  const origin = topicQuestion(topic, []);
  expect(topicQuestion(topic, [{ ...collection[0], origin, generated: true }])).not.toBe(origin);
  expect(topicQuestion(topic, [{ ...collection[0], origin, generated: true, passage: "A note" }])).toBe(origin);
});

it("keeps proposing new topics without recycling private titles or a paused source", () => {
  const topic = "Sailing";
  const prior = [
    {
      ...collection[0],
      origin: topicQuestion(topic, []),
      title: "Private note",
      passage: "Never use this",
      generated: true,
    },
  ];
  const questions = new Set<string>();
  for (let i = 0; i < 9; i++) {
    const origin = topicQuestion(topic, prior);
    expect(origin).not.toContain("Private note");
    expect(origin.length).toBeLessThanOrEqual(350);
    questions.add(origin);
    prior.unshift({ ...collection[0], origin, generated: true, title: "Navigation " + i, passage: "" });
  }
  expect(questions.size).toBe(9);
  expect(editionChoices(emptyShelf, day, [{ ...source, enabled: false }], [discovery])).toEqual([]);
});
