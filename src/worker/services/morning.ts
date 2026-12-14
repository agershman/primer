import { editionChoices, passageQuestion, topicQuestion } from "../../shared/edition.js";
import { readerPaused } from "../db/reader-budget.js";
import { personalOwner, readLessons, readShelf } from "../db/reading.js";
import type { Env } from "../types.js";
import { loadUserSettingsFromDb } from "../util/load-user-settings.js";
import { userToday } from "../util/time.js";
import { ReaderError, researchLesson, researchReady } from "./reading.js";
import { dailyPicks } from "./sources/daily.js";

// The private Worker has one owner. Re-read consent after the source checks.
// A deterministic ID shares the normal atomic daily claim across cron retries.
export async function morningLesson(env: Env) {
  if (!researchReady(env) || !env.ALLOWED_EMAILS) return;
  const db = env.DB;
  const owner = await personalOwner(db, env.ALLOWED_EMAILS.trim());
  if (!owner) return;
  const userId = owner.id;
  const { state } = await readShelf(db, userId);
  const { morning, audience, interests } = state;
  if (!morning || morning === "off" || audience === "young" || (await readerPaused(db, userId))) return;
  const utc = new Date().toISOString().slice(0, 10);
  const day = userToday(owner.timezone);
  const request = { userId, day, audience, id: "morning-" + utc };
  const lessons = await readLessons(db, userId);
  if (lessons.some((l) => l.id === request.id)) return;
  try {
    if (morning === "daily") {
      const settings = await loadUserSettingsFromDb(db, userId);
      if (!settings) return;
      const picks = await dailyPicks(env, { userId, email: owner.email, isAdmin: true, settings }, { checkedOn: utc });
      const choices = editionChoices({ ...state, notes: [] }, day, undefined, picks);
      for (const choice of choices) {
        if (choice.kind !== "source" || !choice.excerpt) continue;
        const { text, title, url } = choice.excerpt;
        if (text.trim().length < 80 || lessons.some((l) => l.passage === text)) continue;
        return await researchLesson(env, {
          ...request,
          passage: text,
          source: url ? { label: title, url } : undefined,
          question: passageQuestion(text, interests),
        });
      }
    }
    if (!interests.length) return;
    const index = Math.floor(Date.parse(utc) / 86400000) % interests.length;
    for (let i = 0; i < interests.length; i++) {
      const topic = interests[(index + i) % interests.length];
      const question = topicQuestion(topic, lessons);
      if (lessons.some((l) => l.origin === question)) continue;
      return await researchLesson(env, { ...request, question });
    }
  } catch (e) {
    // A rejected excerpt, missing evidence or quota stop ends today's attempt.
    if (!(e instanceof ReaderError)) throw e;
  }
}
