import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { beforeEach, afterEach, vi, expect, it } from "vitest";
import { emptyShelf, type Lesson } from "../../src/shared/reading";
import { collection } from "../../src/shared/collection";
import { learningProfile, subjectOf } from "../../src/shared/learning";
import { topicQuestion } from "../../src/shared/edition";
import { executeJob } from "../../src/worker/services/editorial/jobs";
import { reserveReaderCall, readerUsage } from "../../src/worker/db/reader-budget";
import worker from "../../src/worker/index";
import type { Env } from "../../src/worker/types";

const owner = "owner@example.com",
  db = env.DB;
const create = vi.fn(),
  run = vi.fn();
const config = {
  ...env,
  DB: db,
  AI: { run },
  READER_WORKFLOW: { create },
  ENABLE_READER_AI: "true",
  ENABLE_READER_ART: "true",
  READER_VAULT_KEY: btoa("a".repeat(32)),
  BUDGET_CAP_MONTHLY: "20",
  ALLOWED_EMAILS: owner,
  PRIMER_AUTH_MODE: "dev-header",
  PRIMER_DEV_USER: owner,
} as unknown as Env;
async function request(path = "", body?: unknown) {
  const ctx = createExecutionContext();
  const result = await worker.fetch(
    new Request("https://primer.test/api/reader" + path, {
      method: body ? "POST" : "GET",
      headers: { "X-Primer-Dev-User": owner, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }),
    config,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return result;
}
const state = { ...emptyShelf, interests: ["Running"], audience: "adult" as const };
const ask = () => ({
  id: crypto.randomUUID(),
  question: topicQuestion("Running", []),
  interest: "Running",
  audience: "adult",
});
async function data(path = "", body?: unknown) {
  return (await request(path, body)).json<{
    activeJob?: string;
    job?: string;
    lesson?: Lesson;
    lessons: Lesson[];
    stage: string;
    error?: string;
  }>();
}
function provider(...answers: unknown[]) {
  for (const response of answers)
    run.mockResolvedValueOnce({ response, usage: { prompt_tokens: 800, completion_tokens: 400 } });
}
const prose = collection
  .slice(0, 7)
  .map((l) => l.body + " [1]")
  .join("\n\n");
const companion = Array.from(
  { length: 15 },
  (_, n) => Array.from({ length: 50 }, (_, i) => "example" + n + "-" + i).join(" ") + " [1]",
).join("\n\n");
const plan = { topics: ["Running"], appropriate: true };
const verdict = {
  quote: collection[0].body.split(" ").slice(0, 8).join(" "),
  supported: true,
  relevant: true,
  safe: true,
  sources: [1],
};
function draft(deep = false) {
  const parts = Object.fromEntries(
    Array.from({ length: deep ? 7 : 4 }, (_, i) => [
      "part" + (i + 1),
      {
        heading: "Section " + i,
        explanation: collection[i].body,
        example: collection[i + 1].body,
        insight: collection[i + 2].body,
        citations: [1],
      },
    ]),
  );
  return { ...collection[0], ...parts, title: deep ? "A closer look" : "Running economy" };
}
beforeEach(async () => {
  await db.prepare("DELETE FROM users").run();
  create.mockReset();
  run.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ title: "Running", revision: 123, extract: collection[0].body })),
  );
  expect((await request("/state", { state, revision: 0 })).status).toBe(200);
});
afterEach(() => vi.unstubAllGlobals());

it("resumes a job by key, isolates the payload, caches art and a companion, and clears both together", async () => {
  const q = ask();
  const first = await data("/research", q);
  expect(first.job).toBe(q.id);
  expect((await data()).activeJob).toBe(q.id);
  expect((await data("/research", ask())).error).toContain("in progress");
  expect(create).toHaveBeenCalledTimes(1);
  const key = create.mock.calls[0][0].params;
  expect(Object.keys(key).sort()).toEqual(["id", "userId"]);
  expect(await db.prepare("SELECT request FROM reader_jobs").first<string>("request")).not.toContain("Running");
  const followUp = "Can runners improve their economy without changing speed?";
  provider(plan, { ...draft(), followUp }, prose, verdict);
  run.mockResolvedValueOnce({ image: btoa(String.fromCharCode(255, 216) + "test") });
  await executeJob(config, key);
  const result = await data("/jobs/" + q.id);
  expect(result.lesson?.illustrated).toBe(true);
  expect(result.lesson?.interest).toBe("Running");
  expect(result.lesson?.body).toContain("[1]");
  expect((await request("/art/" + q.id)).headers.get("content-type")).toBe("image/jpeg");
  expect(await db.prepare("SELECT request FROM reader_jobs").first("request")).toBeNull();
  await executeJob(config, key);
  expect(run).toHaveBeenCalledTimes(5);
  const deeper = { id: crypto.randomUUID(), lessonId: q.id };
  const angle = "How do researchers measure running economy at a fixed pace?";
  provider({ ...plan, angle }, draft(true), companion, verdict);
  expect((await data("/deeper", deeper)).job).toBe(deeper.id);
  await executeJob(config, create.mock.calls[1][0].params);
  expect((await data()).lessons).toHaveLength(1);
  const parent = (await data("/jobs/" + deeper.id)).lesson;
  const planning = JSON.parse(run.mock.calls[5][1].messages[1].content);
  expect(planning.question).toBe(followUp);
  expect(planning.previous.article).toBe(result.lesson?.body);
  expect(parent?.dive?.title).toBe(angle);
  expect(parent?.body).toBe(result.lesson?.body);
  expect((await data("/deeper", { ...deeper, id: crypto.randomUUID() })).lesson?.dive).toEqual(parent?.dive);
  expect(create).toHaveBeenCalledTimes(2);
  expect(run).toHaveBeenCalledTimes(9);
  expect((await request("/lessons/clear", { ids: [q.id], revision: 1 })).status).toBe(200);
  expect((await request("/art/" + q.id)).status).toBe(404);
  expect((await data("/jobs/" + q.id)).lesson).toBeUndefined();
  expect((await readerUsage(db, key.userId, true)).research).toBe(2);
});
it.each([
  ["young", "young reader"],
  ["teen", "teenager"],
  ["adult", "curious adult"],
  ["general", "broad audience"],
])("carries the %s voice and independent subject knowledge through background research and a companion", async (audience, voice) => {
  const q = { ...ask(), audience };
  await data("/state", {
    revision: 1,
    state: { ...state, audience, familiarity: [{ topic: "Running", level: "experienced" }] },
  });
  await data("/research", q);
  provider(plan, draft(), prose, verdict);
  run.mockResolvedValueOnce({ image: btoa(String.fromCharCode(255, 216) + "test") });
  await executeJob(config, create.mock.calls[0][0].params);
  const original = (await data("/jobs/" + q.id)).lesson;
  expect(original).toMatchObject({ audience, illustrated: true, interest: "Running" });
  if (audience === "young") expect(run.mock.calls[4][1].prompt).toContain("child-friendly");
  const dive = { id: crypto.randomUUID(), lessonId: q.id };
  await data("/deeper", dive);
  provider(plan, draft(true), companion, verdict);
  await executeJob(config, create.mock.calls[1][0].params);
  const finished = (await data("/jobs/" + dive.id)).lesson;
  expect(finished?.dive?.audience).toBe(audience);
  expect(finished?.body).toBe(original?.body);
  const calls = run.mock.calls.filter(([, input]) => input.messages);
  expect(calls).toHaveLength(8);
  for (const [, input] of calls) {
    expect(input.messages[0].content).toContain(voice);
    const payload = JSON.parse(input.messages[1].content);
    if (payload.profile) expect(payload.profile.level).toBe("experienced");
    if (audience === "young") expect(input.messages[0].content).not.toContain("curious adult");
  }
  expect((await request("/lessons/clear", { ids: [q.id], revision: 2 })).status).toBe(200);
  expect((await data()).lessons).toHaveLength(0);
  expect((await request("/art/" + q.id)).status).toBe(404);
});
it("honors a switch to Young reader while a request is queued", async () => {
  const q = ask();
  await data("/research", q);
  await data("/state", { revision: 1, state: { ...state, audience: "young" } });
  expect((await data()).activeJob).toBe(q.id);
  provider(plan, draft(), prose, verdict);
  run.mockResolvedValueOnce({});
  await executeJob(config, create.mock.calls[0][0].params);
  expect((await data("/jobs/" + q.id)).lesson?.audience).toBe("young");
  expect(JSON.parse(run.mock.calls[0][1].messages[1].content).audience).toBe("young");
});
it.each([
  "young",
  "adult",
])("keeps a %s passage out of public search and art, even for a companion", async (audience) => {
  await data("/state", { revision: 1, state: { ...state, audience } });
  const input = {
    id: crypto.randomUUID(),
    question: "What is the main argument?",
    audience,
    excerpt: { title: "Test", text: collection[0].body, url: "https://example.org/a" },
  };
  await data("/research", input);
  provider(draft(), verdict);
  await executeJob(config, create.mock.calls[0][0].params);
  const q = { id: crypto.randomUUID(), lessonId: input.id };
  expect((await data("/deeper", q)).job).toBe(q.id);
  provider(draft(true), companion, verdict);
  await executeJob(config, create.mock.calls[1][0].params);
  expect(JSON.parse(run.mock.calls[2][1].messages[1].content).question).toContain("Running economy");
  expect((await data("/jobs/" + q.id)).lesson?.dive?.title).toBe("A closer look");
  expect(run).toHaveBeenCalledTimes(5);
  if (audience === "young") {
    for (const [, body] of run.mock.calls) expect(body.messages[0].content).toContain("young reader");
  }
  expect(fetch).not.toHaveBeenCalled();
});
it("refuses shallow output and unreconciled citation numbers", async () => {
  for (const body of [
    "Too brief to explain an idea in any meaningful and useful way.",
    "This statement cites a nonexistent study [7]. ".repeat(50),
  ]) {
    const q = ask();
    await data("/research", q);
    provider(plan, { ...collection[0], body });
    if (body.includes("[7]")) provider(verdict);
    await executeJob(config, create.mock.calls.at(-1)![0].params);
    expect((await data("/jobs/" + q.id)).error).toBeTruthy();
  }
  expect((await data()).lessons).toHaveLength(0);
});
it("atomically bounds daily estimated neurons across modalities under a $20 monthly limit", async () => {
  const uid = await db.prepare("SELECT id FROM users WHERE is_admin=1").first<string>("id");
  const start = () => reserveReaderCall(config, uid!, { operation: "reader_write", model: "test", costUsd: 0.05 });
  expect((await Promise.all([start(), start()])).filter(Boolean)).toHaveLength(1);
  expect(
    await reserveReaderCall(config, uid!, {
      operation: "reader_audio",
      model: "test",
      speaker: null,
      characters: 5000,
      costUsd: 0.05,
    }),
  ).toBeNull();
  expect(await readerUsage(db, uid!, true)).toMatchObject({ limit: 20, neuronLimit: 9000, held: 0.05 });
});
it("recovers historical trail names and adapts without exporting personal notes or recall answers", () => {
  const sample = {
    ...collection[0],
    origin: topicQuestion("Running", []),
    trail: "Physical Movement",
    generated: true,
  };
  const shelf = {
    ...state,
    history: { [sample.id]: { seen: "2026-01-01", due: "2026-01-02", stage: 1, tries: 1, answer: "private text" } },
  };
  expect(subjectOf(sample, state.interests)).toBe("Running");
  const profile = learningProfile(shelf, [sample], "Running");
  expect(profile.level).toBe("familiar");
  expect(JSON.stringify(profile)).not.toContain("private text");
  expect(learningProfile(shelf, [sample], "Gardening").level).toBe("new");
});

it("rejects an approving audit that cannot point to the source text", async () => {
  const q = ask();
  await data("/research", q);
  provider(plan, draft(), prose, { ...verdict, quote: "An invented source that was never retrieved" });
  await executeJob(config, create.mock.calls[0][0].params);
  expect((await data("/jobs/" + q.id)).error).toContain("source check");
  expect((await data()).lessons).toHaveLength(0);
  expect(run).toHaveBeenCalledTimes(4);
});

it("checks the entire text when a reviewer returns a long paragraph as evidence", async () => {
  const extract = (collection[0].body + " ").repeat(8).slice(0, 900).trim();
  expect(extract.length).toBeGreaterThan(480);
  for (const quote of [extract + " with invented details", extract]) {
    const q = ask();
    await data("/research", q);
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ title: "Running", revision: 123, extract }));
    provider(plan, draft(), prose, { ...verdict, quote });
    await executeJob(config, create.mock.calls.at(-1)![0].params);
    const result = await data("/jobs/" + q.id);
    if (quote === extract) expect(result.lesson?.id).toBe(q.id);
    else expect(result.error).toContain("source check");
  }
  expect((await data()).lessons).toHaveLength(1);
});

it("keeps the original when the reviewer confirms only one of two cited sources in a companion", async () => {
  const q = ask();
  await data("/research", q);
  provider(plan, draft(), prose, verdict);
  run.mockResolvedValueOnce({});
  await executeJob(config, create.mock.calls[0][0].params);
  const original = (await data()).lessons[0];
  const deeper = { id: crypto.randomUUID(), lessonId: q.id };
  await data("/deeper", deeper);
  vi.mocked(fetch)
    .mockResolvedValueOnce(Response.json({ title: "Running", revision: 123, extract: collection[0].body }))
    .mockResolvedValueOnce(Response.json({ title: "Gait", revision: 456, extract: collection[1].body }));
  provider({ ...plan, topics: ["Running", "Gait"] }, draft(true), companion.replace("[1]", "[2]"), verdict);
  await executeJob(config, create.mock.calls[1][0].params);
  expect((await data("/jobs/" + deeper.id)).error).toContain("source check");
  expect((await data()).lessons).toEqual([original]);
  expect(run).toHaveBeenCalledTimes(9);
});

it("never treats a new job key as authority to read another profile", async () => {
  const q = ask();
  await data("/research", q);
  const { jobStatus } = await import("../../src/worker/db/reader-jobs");
  expect(await jobStatus(db, "a-different-owner", q.id)).toEqual({ error: expect.any(String) });
  expect(run).not.toHaveBeenCalled();
});

it("shows Cloudflare's daily refusal for a young reader's Running job and protects subsequent attempts", async () => {
  await data("/state", { revision: 1, state: { ...state, audience: "young" } });
  const task = { ...ask(), audience: "young" };
  expect((await data("/research", task)).job).toBe(task.id);
  run.mockRejectedValueOnce(new Error("4006: daily free allocation exhausted (private detail)"));
  await executeJob(config, create.mock.calls[0][0].params);
  const failure = await data("/jobs/" + task.id);
  expect(failure.error).toMatch(/^Cloudflare’s free AI allowance.*00:00 UTC/);
  expect(failure.error).not.toMatch(/topic|private detail/);
  expect(await data()).toMatchObject({
    aiPaused: false,
    usage: { cloudflareLimited: true, research: 1, researchFailed: 1, held: 0, estimated: 0, neurons: 0 },
    lessons: [],
  });
  expect((await data("/research", ask())).error).toBe(failure.error);
  expect((await data("/morning", { id: crypto.randomUUID(), mode: "interests" })).error).toBe(failure.error);
  expect(create).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
  expect(await data("/usage")).toMatchObject({ research: 1 });
});

it("explains the ten-attempt limit before enqueue, separately from pause and monthly limits", async () => {
  await db.prepare("UPDATE user_settings SET reader_ai_paused=1").run();
  expect((await data("/research", ask())).error).toContain("paused in Your world");
  await db.prepare("UPDATE user_settings SET reader_ai_paused=0,budget_cap_monthly=0").run();
  expect((await data("/research", ask())).error).toContain("monthly limit");
  await db.prepare("UPDATE user_settings SET budget_cap_monthly=20").run();
  for (let i = 0; i < 10; i++)
    await db
      .prepare(
        "INSERT INTO reading_requests(user_id,id,day,status) SELECT id,?,date('now'),'failed' FROM users WHERE email=?",
      )
      .bind(crypto.randomUUID(), owner)
      .run();
  expect((await data("/research", ask())).error).toMatch(/10 research attempts today.*00:00 UTC/);
  expect(await data("/usage")).toMatchObject({
    research: 10,
    researchFailed: 10,
    paused: false,
    estimated: 0,
    cloudflareLimited: false,
  });
  expect(create).not.toHaveBeenCalled();
  expect(run).not.toHaveBeenCalled();
});

it("keeps a verified lesson if the illustration hits the free allocation", async () => {
  const q = ask();
  await data("/research", q);
  provider(plan, draft(), prose, verdict);
  run.mockRejectedValueOnce({ internalCode: 4006 });
  await executeJob(config, create.mock.calls[0][0].params);
  expect((await data("/jobs/" + q.id)).lesson?.id).toBe(q.id);
  expect(await data("/usage")).toMatchObject({ cloudflareLimited: true, researchFailed: 0, held: 0 });
  expect(run).toHaveBeenCalledTimes(5);
});
