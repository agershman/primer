import type { Discovery, Excerpt, ReadingSource } from "./reader-sources.js";
import { activeNotes, type Lesson, overlap, type Shelf, terms } from "./reading.js";

// Keep the three evidence paths distinct. A private passage, even a short one,
// must never turn into a public topic when it can't be used.
export type Focus =
  | { kind: "interest"; id: string; label: string }
  | { kind: "note"; id: string; label: string; note: Shelf["notes"][number] }
  | { kind: "source"; id: string; label: string; source: ReadingSource; excerpt?: Excerpt };

export function editionChoices(
  state: Shelf,
  day: string,
  following: ReadingSource[] | undefined,
  discoveries: Discovery[],
): Focus[] {
  if (state.audience === "young") return [];
  const choices: Focus[] = [];
  const topics = terms(state.interests.join(" "));
  const sources: ReadingSource[] =
    following ??
    discoveries.map((d) => ({
      id: d.id,
      kind: "publication",
      label: d.publication,
      enabled: true,
      daily: true,
    }));
  const selections = sources
    .filter((s) => s.enabled)
    .map((source) => {
      const pick = source.daily ? discoveries.find((d) => d.id === source.id) : undefined;
      const excerpt = pick && { title: pick.title, text: pick.text, url: pick.url };
      return { kind: "source" as const, id: "source:" + source.id, label: source.label, source, excerpt };
    });
  const score = (f: (typeof selections)[number]) => (f.excerpt ? overlap(topics, f.excerpt.text) + 1 : 0);
  selections.sort((a, b) => score(b) - score(a));
  choices.push(...selections.filter((s) => s.excerpt));
  for (const note of activeNotes(state, day)) {
    const label = note.source?.label ?? note.text.split("\n")[0].slice(0, 72);
    choices.push({ kind: "note", id: "note:" + note.id, label, note });
  }
  for (const label of [...state.interests].reverse())
    choices.push({ kind: "interest", id: "interest:" + label, label });
  choices.push(...selections.filter((s) => !s.excerpt));
  return choices;
}

export function topicQuestion(topic: string, lessons: Lesson[]) {
  const questions = [
    `What’s one central idea in ${topic}, and how does it work?`,
    `What concrete example best explains ${topic}?`,
    `What’s a common misconception about ${topic}, and what does the evidence show?`,
    `What discovery changed how we understand ${topic}?`,
    `How does ${topic} work in practice, and what limits it?`,
  ];
  // Continue only public lessons from this topic. Never put a passage title
  // or a saved note in a question that may be used for a public lookup.
  const previous = lessons.filter((l) => l.generated && !l.passage && l.origin);
  const asked = new Set(previous.map((l) => l.origin));
  const next = questions.find((q) => !asked.has(q));
  if (next) return next;
  const follow = `What idea in ${topic} builds on`;
  for (const lesson of previous) {
    if (!lesson.origin || (!questions.includes(lesson.origin) && !lesson.origin.startsWith(follow + " “"))) continue;
    const suggestion = `${follow} “${lesson.title}”, and how are they connected?`;
    if (!asked.has(suggestion)) return suggestion;
  }
  return questions[0];
}

export function passageQuestion(text: string, interests: string[]) {
  const words = terms(text);
  const related = interests.find((t) => {
    const tokens = terms(t);
    return tokens.size && [...tokens].every((w) => words.has(w));
  });
  return related
    ? `What does this passage explain about ${related}, and what details support it?`
    : "What’s the main idea here, and which details in the passage explain it?";
}
