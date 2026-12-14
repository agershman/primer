import { type Context, Hono } from "hono";
import { stream } from "hono/streaming";
import { collection } from "../../shared/collection.js";
import {
  clearLessonsInput,
  diveInput,
  exploreInput,
  type Lesson,
  runMorningInput,
  updateShelf,
} from "../../shared/reading-schemas.js";
import { parseBody } from "../../shared/schemas.js";
import { createNotification, transitionNotification } from "../db/notifications-queries.js";
import { readerPaused, reserveReaderCall } from "../db/reader-budget.js";
import { activeJob, jobStatus } from "../db/reader-jobs.js";
import { clearGeneratedLessons, readLesson, readLessons, readShelf, saveShelf } from "../db/reading.js";
import { requireAdmin } from "../middleware/require-admin.js";
import { deepen, enqueue } from "../services/editorial/jobs.js";
import { runMorningNow } from "../services/morning.js";
import { listSources } from "../services/reader-sources.js";
import { ReaderError, researchLesson, researchReady } from "../services/reading.js";
import { dailyPicks } from "../services/sources/daily.js";
import { audioCostUsd, generateTtsResponse, resolveTtsModel } from "../services/tts.js";
import type { Env, UserContext } from "../types.js";
import { userToday } from "../util/time.js";

type AppEnv = { Bindings: Env; Variables: { user: UserContext } };
async function sourceUpdates(env: Env, user: UserContext, young: boolean) {
  if (!user.isAdmin || young) return { following: [], discoveries: [] };
  const following = (await listSources(env, user)).sources.filter((s) => s.enabled);
  const discoveries = following.some((s) => s.daily) ? await dailyPicks(env, user, { following }) : [];
  return { following, discoveries };
}
export const readingRoutes = new Hono<AppEnv>();
readingRoutes.get("/reader", async (c) => {
  const user = c.get("user");
  const [shelf, lessons] = await Promise.all([readShelf(c.env.DB, user.userId), readLessons(c.env.DB, user.userId)]);
  return c.json({
    ...shelf,
    ...(await sourceUpdates(c.env, user, shelf.state.audience === "young")),
    lessons: shelf.state.audience === "young" ? [] : lessons,
    activeJob:
      c.env.READER_WORKFLOW && shelf.state.audience !== "young" ? await activeJob(c.env.DB, user.userId) : undefined,
    canResearch: researchReady(c.env),
    aiPaused: await readerPaused(c.env.DB, user.userId),
    canManageSources: user.isAdmin,
    canConnect: user.isAdmin && !!c.env.READER_VAULT_KEY,
  });
});
readingRoutes.get("/reader/daily", async (c) => {
  const user = c.get("user");
  const shelf = await readShelf(c.env.DB, user.userId);
  if (c.req.query("edition") === "1") {
    const young = shelf.state.audience === "young";
    const id = "morning-" + new Date().toISOString().slice(0, 10);
    const morningLesson =
      user.isAdmin && !young && shelf.state.morning && shelf.state.morning !== "off"
        ? ((await readLesson(c.env.DB, user.userId, id)) ?? null)
        : null;
    return c.json({ ...(await sourceUpdates(c.env, user, young)), morningLesson });
  }
  return c.json(shelf.state.audience === "young" ? [] : await dailyPicks(c.env, user));
});
readingRoutes.post("/reader/state", async (c) => {
  const req = await parseBody(c.req.raw, updateShelf);
  if (!req.ok) return c.json(req.error, 400);
  const user = c.get("user");
  const { revision, state } = req.data;
  const json = JSON.stringify(state);
  if (new TextEncoder().encode(json).length > 800000)
    return c.json({ error: "Shelf is full. Remove old notes first." }, 413);
  const db = c.env.DB;
  const saved = await saveShelf(db, user.userId, revision, json);
  if (!saved) return c.json({ error: "Newer changes exist. Reload to see them." }, 409);
  return c.json({ revision: revision + 1 });
});
readingRoutes.post("/reader/research", async (c) => {
  const req = await parseBody(c.req.raw, exploreInput);
  if (!req.ok) return c.json(req.error, 400);
  const { DB: db } = c.env;
  const user = c.get("user");
  const { id, question, audience, noteId, excerpt, interest } = req.data;
  const stored = await readShelf(db, user.userId);
  if (stored.state.audience === "young" || audience === "young")
    return c.json({ error: "This profile uses the edited collection." }, 403);
  const note = noteId ? stored.state.notes.find((n) => n.id === noteId) : undefined;
  if (excerpt && !user.isAdmin) return c.json({ error: "Only the owner can use connected sources." }, 403);
  const passage = note?.text ?? excerpt?.text;
  if (noteId && (!passage || passage.length < 80))
    return c.json({ error: "A saved passage of at least 80 characters is required." }, 400);
  const task = {
    userId: user.userId,
    id,
    question,
    audience,
    day: userToday(user.timezone),
    passage,
    interest: !passage && interest && stored.state.interests.includes(interest) ? interest : undefined,
    source: excerpt?.url ? { label: excerpt.title, url: excerpt.url } : note?.source,
  };
  if (c.env.READER_WORKFLOW && user.isAdmin) return c.json(await enqueue(c.env, user.userId, task), 202);
  return sendLesson(c, () => researchLesson(c.env, task));
});
readingRoutes.post("/reader/deeper", async (c) => {
  const req = await parseBody(c.req.raw, diveInput);
  if (!req.ok) return c.json(req.error, 400);
  const user = c.get("user");
  const db = c.env.DB;
  if ((await readShelf(db, user.userId)).state.audience === "young")
    return c.json({ error: "This profile uses the edited collection." }, 403);
  const target = await readLesson(db, user.userId, req.data.lessonId);
  if (!target) return c.json({ error: "Lesson unavailable." }, 404);
  if (target.dive) return c.json({ lesson: target });
  if (c.env.READER_WORKFLOW && user.isAdmin) return c.json(await enqueue(c.env, user.userId, req.data), 202);
  return sendLesson(c, () => deepen(c.env, user.userId, req.data.id, target, userToday(user.timezone)));
});
readingRoutes.get("/reader/jobs/:id", async (c) => {
  const user = c.get("user");
  if ((await readShelf(c.env.DB, user.userId)).state.audience === "young")
    return c.json({ error: "This profile uses the edited collection." }, 403);
  return c.json(await jobStatus(c.env.DB, user.userId, c.req.param("id")));
});
readingRoutes.get("/reader/art/:id", async (c) => {
  const user = c.get("user");
  const row = await c.env.DB.prepare("SELECT image FROM reader_plates WHERE user_id=? AND id=?")
    .bind(user.userId, c.req.param("id"))
    .first<ArrayBuffer | number[]>("image");
  if (!row) return c.notFound();
  return new Response(Array.isArray(row) ? new Uint8Array(row) : row, {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
});
readingRoutes.post("/reader/morning", requireAdmin, async (c) => {
  const req = await parseBody(c.req.raw, runMorningInput);
  if (!req.ok) return c.json(req.error, 400);
  const user = c.get("user");
  if ((await readShelf(c.env.DB, user.userId)).state.audience === "young")
    return c.json({ error: "This profile uses the edited collection." }, 403);
  if (c.env.READER_WORKFLOW) return c.json(await enqueue(c.env, user.userId, req.data), 202);
  return sendLesson(c, () => runMorningNow(c.env, user, req.data));
});
readingRoutes.post("/reader/lessons/clear", requireAdmin, async (c) => {
  const req = await parseBody(c.req.raw, clearLessonsInput);
  if (!req.ok) return c.json(req.error, 400);
  const { revision, ids } = req.data;
  const result = await clearGeneratedLessons(c.env.DB, c.get("user").userId, revision, ids);
  if (!result) return c.json({ error: "Lessons or reading progress changed. Reload before clearing." }, 409);
  return c.json(result);
});

async function sendLesson(c: Context<AppEnv>, generate: () => Promise<Lesson>) {
  const db = c.env.DB;
  const user = c.get("user");
  const notice = await createNotification(db, user.userId, {
    kind: "reading_research",
    title: "Looking for sources",
    status: "in_progress",
    actionUrl: "/trails",
  });
  const work = (async () => {
    let lesson: Lesson | undefined;
    let error: string | undefined;
    try {
      lesson = await generate();
    } catch (e) {
      error = e instanceof ReaderError ? e.message : "Research is unavailable right now.";
    }
    await transitionNotification(db, user.userId, notice.id, {
      status: lesson ? "ready" : "failed",
      title: lesson?.title ?? "No new lesson",
      body: error ?? "Your lesson is in Trails.",
      actionUrl: lesson ? "/read/" + lesson.id : "/trails",
    }).catch(() => {});
    return { lesson, error };
  })();
  c.executionCtx.waitUntil(work);
  c.header("Content-Type", "application/json");
  return stream(c, async (out) => {
    await out.write(" ");
    const timer = setInterval(() => void out.write(" "), 18000);
    try {
      await out.write(JSON.stringify(await work));
    } finally {
      clearInterval(timer);
    }
  });
}
readingRoutes.get("/reader/audio/:id", async (c) => {
  // A resource probe or cross-site embed must never start billable work.
  if (
    c.req.method !== "GET" ||
    c.req.header("sec-fetch-site") === "cross-site" ||
    c.req.header("purpose") === "prefetch" ||
    c.req.header("sec-purpose")?.includes("prefetch")
  )
    return c.body(null, 403);
  const user = c.get("user");
  const db = c.env.DB;
  const id = c.req.param("id");
  const lesson = collection.find((l) => l.id === id) ?? (await readLesson(db, user.userId, id));
  if (!lesson) return c.json({ error: "Lesson unavailable" }, 404);
  if (!researchReady(c.env)) return c.json({ error: "Narration paused" }, 429);
  const mode = c.req.query("level");
  const text = [
    lesson.title,
    lesson.intro,
    mode === "simple" ? lesson.simple : lesson.body,
    mode === "deep" ? (lesson.dive?.body ?? lesson.deep) : "",
    lesson.tryIt,
  ]
    .filter(Boolean)
    .join(". ")
    .replace(/\[\d+\]|##/g, "");
  const model = resolveTtsModel(user, "aura-asteria");
  const admitted = await reserveReaderCall(c.env, user.userId, {
    operation: "reader_audio",
    model: model.id,
    characters: text.length,
    speaker: model.speaker ?? null,
    costUsd: audioCostUsd(model, text.length),
  });
  if (!admitted) return c.json({ error: "Cloud narration is paused or at its limit." }, 429);
  // The admission row already records the full text. Do not record it twice.
  return generateTtsResponse(c.env, text, model);
});
