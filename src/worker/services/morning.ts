import { editionChoices, passageQuestion, topicQuestion } from "../../shared/edition.js";
import type { RunMorningInput } from "../../shared/reading-schemas.js";
import { readerPaused, readerUsage } from "../db/reader-budget.js";
import { personalOwner, readLessons, readShelf } from "../db/reading.js";
import type { Env, UserContext } from "../types.js";
import { loadUserSettingsFromDb } from "../util/load-user-settings.js";
import { userToday } from "../util/time.js";
import { type Progress, ReaderError, researchLesson, researchReady } from "./reading.js";
import { dailyPicks, refreshWatches } from "./sources/daily.js";

// The private Worker has one owner. Re-read consent after the source checks.
// A deterministic ID shares the normal atomic daily claim across cron retries.
export async function morningLesson(env: Env) {
  if (!researchReady(env) || !env.ALLOWED_EMAILS) return;
  const db = env.DB;
  const owner = await personalOwner(db, env.ALLOWED_EMAILS.trim());
  if (!owner) return;
  try {
    await generateMorning(env, owner);
  } catch (e) {
    // A failed scheduled attempt ends the run. A manual run surfaces the reason.
    if (!(e instanceof ReaderError)) throw e;
  }
}

export async function runMorningNow(
  env: Env,
  user: Pick<UserContext, "userId" | "settings" | "timezone" | "email" | "isAdmin">,
  input: RunMorningInput,
  progress?: Progress,
) {
  if (!user.isAdmin || !researchReady(env)) throw new ReaderError("Lesson creation is unavailable.");
  const usage = await readerUsage(env.DB, user.userId, true);
  if (usage.paused) throw new ReaderError("Cloud AI is paused in Your world.");
  if (usage.estimated >= usage.limit) throw new ReaderError("Research is paused at the monthly limit.");
  if (usage.research >= usage.researchLimit)
    throw new ReaderError("Today’s research requests have been used. Try again after 00:00 UTC.");
  if (input.mode === "daily") {
    if ((await readShelf(env.DB, user.userId)).state.audience === "young")
      throw new ReaderError("This profile uses the edited collection.");
    await refreshWatches(env, user, true);
  }
  const result = await generateMorning(
    env,
    { id: user.userId, email: user.email, timezone: user.timezone },
    input,
    progress,
  );
  if (!result)
    throw new ReaderError("No new material yet. Add a public interest or choose a new passage in Your sources.");
  return result;
}

async function generateMorning(
  env: Env,
  owner: { id: string; email: string; timezone: string | null },
  manual?: RunMorningInput,
  progress?: Progress,
) {
  const db = env.DB;
  const userId = owner.id;
  const { state } = await readShelf(db, userId);
  const { audience, interests } = state;
  const morning = manual?.mode ?? state.morning;
  if (!morning || morning === "off" || audience === "young" || (await readerPaused(db, userId))) return;
  const utc = new Date().toISOString().slice(0, 10);
  const day = userToday(owner.timezone);
  const request = { progress, userId, day, audience, id: manual?.id ?? "morning-" + utc };
  const lessons = await readLessons(db, userId);
  if (lessons.some((l) => l.id === request.id)) {
    if (manual) throw new ReaderError("Already submitted. Check Trails.");
    return;
  }
  if (morning === "daily") {
    const settings = await loadUserSettingsFromDb(db, userId);
    if (!settings) return;
    const picks = await dailyPicks(env, { userId, email: owner.email, isAdmin: true, settings }, { checkedOn: utc });
    const choices = editionChoices({ ...state, notes: [] }, day, undefined, picks);
    for (const choice of choices) {
      if (choice.kind !== "source" || !choice.excerpt) continue;
      const { text, title, url } = choice.excerpt;
      if (text.trim().length < 80 || lessons.some((l) => l.passage === text)) continue;
      return researchLesson(env, {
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
    return researchLesson(env, { ...request, interest: topic, question });
  }
}
