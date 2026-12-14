import { topicQuestion } from "./edition.js";
import type { Lesson, Shelf } from "./reading.js";

// Recover the original interest on earlier editions without modifying saved records.
export function subjectOf(lesson: Lesson, interests: string[]) {
  if (lesson.interest) return lesson.interest;
  if (!lesson.passage && lesson.origin) {
    const origin = lesson.origin.toLowerCase();
    const topic =
      interests.find((t) => topicQuestion(t, []).toLowerCase() === origin) ??
      [...interests]
        .sort((a, b) => b.length - a.length)
        .find(
          (t) =>
            origin.includes(" " + t.toLowerCase() + ",") ||
            origin.includes(" " + t.toLowerCase() + "?") ||
            origin.startsWith("what idea in " + t.toLowerCase() + " builds on"),
        );
    if (topic) return topic;
  }
  return lesson.trail;
}

export function learningProfile(state: Shelf, lessons: Lesson[], topic?: string) {
  const history = topic
    ? lessons.filter((l) => !l.passage && subjectOf(l, state.interests).toLowerCase() === topic.toLowerCase())
    : [];
  const reviews = history.flatMap((l) => (state.history[l.id] ? [state.history[l.id]] : []));
  const remembered = reviews.filter((r) => r.stage > 0).length;
  const difficulties = reviews.filter((r) => r.stage === 0).length;
  const chosen = state.familiarity?.find((f) => f.topic === topic)?.level;
  const level = chosen ?? (remembered >= 3 && !difficulties ? "experienced" : remembered ? "familiar" : "new");
  // Never send the reader's free-text answers, unrelated titles or notes.
  return { level, remembered, difficulties, earlier: history.slice(0, 5).map((l) => l.title) };
}
export function proseWords(text: string) {
  return text
    .replace(/\[\d+\]|##/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}
