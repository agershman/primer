// Pure reader rules. Keep validation code out of the browser bundle.
import type { Lesson, Shelf } from "./reading-schemas.js";

export type { Lesson, ReaderData, Shelf } from "./reading-schemas.js";

export const emptyShelf: Shelf = {
  first: true,
  last: null,
  featured: null,
  edition: null,
  level: "regular",
  audience: "general",
  saved: [],
  muted: [],
  interests: [],
  notes: [],
  history: {},
};
export function nextDay(start: string, days: number) {
  const d = new Date(start + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function reviewResult(
  old: Shelf["history"][string] | undefined,
  day: string,
  remembered: boolean,
  answer: string,
) {
  const stage = remembered ? Math.min((old?.stage ?? 0) + 1, 5) : 0;
  return {
    seen: day,
    due: nextDay(day, [1, 3, 7, 14, 30, 60][stage]),
    stage,
    tries: (old?.tries ?? 0) + 1,
    answer: answer.trim().slice(0, 1500),
  };
}
const ignored = new Set(
  "the this that which when with where what how why for can does from and are into about one use your their they will you learn more".split(
    " ",
  ),
);
export function terms(text: string) {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => !ignored.has(w)));
}
export function overlap(words: Set<string>, text: string) {
  return [...terms(text)].filter((w) => words.has(w)).length;
}
export function chooseLesson(lessons: Lesson[], text: string) {
  const words = terms(text);
  const ranked = lessons
    .map((item) => ({ item, score: overlap(words, item.keywords + " " + item.trail) }))
    .sort((a, b) => b.score - a.score);
  return ranked[0]?.score ? ranked[0].item : undefined;
}
export function activeNotes(state: Shelf, today: string) {
  return state.notes.filter((n) => n.purpose !== "reference" && (!n.until || n.until >= today));
}
export function preferences(state: Shelf, today: string) {
  return (
    activeNotes(state, today)
      .map((n) => n.text)
      .join(" ") +
    " " +
    state.interests.join(" ")
  );
}

export function pickEdition(lessons: Lesson[], state: Shelf, today: string, discovery = "") {
  const choices = lessons.filter((l) => !state.muted.includes(l.id));
  if (!choices.length) return undefined;
  const available = choices.some((l) => !state.history[l.id]) ? choices.filter((l) => !state.history[l.id]) : choices;
  const preferred = preferences(state, today) + " " + discovery;
  const match = chooseLesson(available, preferred);
  if (match) return match;
  const ranked = available.filter((l) => state.interests.includes(l.trail));
  const pool = ranked.length ? ranked : available;
  return pool[Math.floor(Date.parse(today + "T00:00:00Z") / 86400000) % pool.length];
}
