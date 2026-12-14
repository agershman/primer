import type { Lesson, RunMorningInput } from "../../../shared/reading-schemas.js";
import { readerUsage } from "../../db/reader-budget.js";
import { activeJob, endJob, stageJob, startJob } from "../../db/reader-jobs.js";
import { personalOwner, readLesson, readShelf } from "../../db/reading.js";
import type { Env } from "../../types.js";
import { loadUserSettingsFromDb } from "../../util/load-user-settings.js";
import { userToday } from "../../util/time.js";
import { runMorningNow } from "../morning.js";
import { ReaderError, type ResearchRequest, researchLesson } from "../reading.js";
import { seal, unseal } from "../sources/vault.js";

export type Work = RunMorningInput | Omit<ResearchRequest, "progress" | "parent"> | { id: string; lessonId: string };
export async function enqueue(env: Env, userId: string, task: Work) {
  if (!env.READER_WORKFLOW) throw Error("Workflow not bound");
  const db = env.DB;
  const { id } = task;
  const budget = await readerUsage(db, userId, true);
  if (budget.paused || budget.limit <= budget.estimated || budget.research >= budget.researchLimit)
    return { error: "AI is paused or at its limit. Check AI usage in Your world." };
  const payload = await seal(env, userId + "/" + id, task);
  if (!(await startJob(db, userId, id, payload))) {
    const existing = await activeJob(db, userId);
    return existing === id
      ? { job: id }
      : { error: "Another request is in progress or was already submitted. Check Trails." };
  }
  try {
    await env.READER_WORKFLOW.create({ id, params: { userId, id } });
    return { job: id, stage: "queued" };
  } catch {
    const error = "Couldn’t start the edition. Check Trails before trying again.";
    await endJob(db, userId, id, { error });
    return { error };
  }
}

export async function deepen(
  env: Env,
  userId: string,
  id: string,
  lesson: Lesson,
  day: string,
  progress?: ResearchRequest["progress"],
) {
  if (lesson.dive) return lesson;
  const { state } = await readShelf(env.DB, userId);
  return researchLesson(env, {
    userId,
    id,
    day,
    progress,
    audience: state.audience,
    parent: lesson,
    passage: lesson.passage,
    source: lesson.passage ? lesson.sources[0] : undefined,
    // The original prompt may be a broad starter such as "one central idea".
    // Continue the published piece, including older editions without a follow-up.
    question:
      lesson.followUp ??
      "What mechanism explains the central result in “" + lesson.title + "”, and where does it break down?",
  });
}

export async function executeJob(env: Env, { userId, id }: { userId: string; id: string }) {
  const db = env.DB;
  const row = await db
    .prepare("SELECT request FROM reader_jobs WHERE user_id=? AND id=? AND request IS NOT NULL")
    .bind(userId, id)
    .first<{ request: string }>();
  if (!row) return;
  const progress = (stage: string) => stageJob(db, userId, id, stage);
  try {
    const owner = await personalOwner(db, env.ALLOWED_EMAILS ?? "");
    if (owner?.id !== userId || (await readShelf(db, userId)).state.audience === "young")
      throw new ReaderError("This reading profile cannot generate lessons.");
    const task = await unseal<Work>(env, userId + "/" + id, row.request);
    let lesson: Lesson;
    if ("mode" in task) {
      const settings = await loadUserSettingsFromDb(db, userId);
      if (!settings) throw Error("Missing settings");
      await progress("references");
      lesson = await runMorningNow(
        env,
        { userId, settings, email: owner.email, isAdmin: true, timezone: owner.timezone ?? "UTC" },
        task,
        progress,
      );
    } else if ("lessonId" in task) {
      const parent = await readLesson(db, userId, task.lessonId);
      if (!parent) throw new ReaderError("This lesson is unavailable.");
      lesson = await deepen(env, userId, id, parent, userToday(owner.timezone), progress);
    } else {
      lesson = await researchLesson(env, { ...task, id, userId, progress });
    }
    await endJob(db, userId, id, { lessonId: lesson.id });
  } catch (e) {
    await endJob(db, userId, id, {
      error: e instanceof ReaderError ? e.message : "Research was interrupted. Check Trails before trying again.",
    });
  }
}
