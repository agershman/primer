// The demo returns fully hydrated objects. The real Worker used to return
// ids, omit inline quizzes, report blocked runs as generated, and replace
// today's lessons on a duplicate cron. Exercise actual D1 and both sides
// of the generation stream, stubbing only the external HTTP services.
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../../src/worker/index";
import type { Env } from "../../src/worker/types";

const db = env.DB;
const bindings = {
  ...env,
  DB: db,
  PRIMER_AUTH_MODE: "dev-header",
  PRIMER_DEV_USER: "reader@example.com",
  GITHUB_TOKEN: "fixture",
  ANTHROPIC_API_KEY: "fixture",
  OPENAI_API_KEY: "",
  BUDGET_CAP_MONTHLY: "35",
} as Env;

async function request(path: string, method = "GET", body?: unknown, config = bindings) {
  const ctx = createExecutionContext();
  const response = await worker.fetch(
    new Request("https://primer.test/api/" + path, {
      method,
      headers: { "X-Client-Timezone": "America/New_York", "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }),
    config,
    ctx,
  );
  const data = (await response.json()) as any;
  await waitOnExecutionContext(ctx);
  return { status: response.status, data };
}

const calls: string[] = [];
beforeEach(async () => {
  calls.length = 0;
  await db.prepare("DELETE FROM users").run();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      if (String(url).startsWith("https://api.github.com/search/issues?")) {
        return Response.json({
          total_count: 1,
          items: [
            {
              number: 7,
              title: "Bound pool size for Postgres connections",
              body: "Database clients exhaust available sessions under load.",
              html_url: "https://github.com/example/test/pull/7",
              repository_url: "https://api.github.com/repos/example/test",
              state: "open",
              labels: [],
              user: { login: "reader" },
              created_at: "2026-01-01",
              updated_at: "2026-01-01",
            },
          ],
        });
      }
      const body = JSON.parse(init.body as string);
      calls.push(body.model);
      const prompt = body.messages.at(-1).content;
      const writer = prompt.startsWith("Write a ");
      const data = writer
        ? {
            title: "Where connections wait",
            content: [{ type: "text", value: "A <cite>pool</cite> bounds database concurrency." }],
            resources: [],
          }
        : prompt.startsWith("Generate a calibration")
          ? {
              question: "Where does a request wait?",
              context: "At saturation",
              expectedDepthIndicators: { "2": "Explains queueing" },
            }
          : prompt.includes("Their answer:")
            ? {
                assessedDepth: 2.5,
                reasoning: "Identified the queue.",
                gaps: { summary: "", specifics: [] },
                learningPath: [],
              }
            : { concepts: [{ name: "Connection pooling", category: "Databases", aliases: [] }] };
      if (String(url).includes("api.openai.com")) {
        return Response.json({
          choices: [{ message: { content: JSON.stringify(data) }, finish_reason: "stop" }],
          usage: {
            prompt_tokens: 1000,
            prompt_tokens_details: { cached_tokens: 200 },
            completion_tokens: 100,
            completion_tokens_details: { reasoning_tokens: 30 },
          },
        });
      }
      const search = writer
        ? [
            { type: "text", text: "Looking up the documentation." },
            {
              type: "web_search_tool_result",
              content: { type: "web_search_tool_result_error", error_code: "unavailable" },
            },
            {
              type: "web_search_tool_result",
              content: [{ type: "web_search_result", url: "https://example.com/docs", title: "Manual" }],
            },
          ]
        : [];
      return Response.json({
        id: "msg",
        model: body.model,
        content: [...search, { type: "text", text: JSON.stringify(data) }],
        stop_reason: "end_turn",
        usage: { input_tokens: 1000, output_tokens: 100, server_tool_use: { web_search_requests: writer ? 1 : 0 } },
      });
    }),
  );
  const saved = await request("settings", "PATCH", {
    enabledSourceIds: ["github"],
    signalSurfaceMap: { github: { username: "reader", includeAssigned: false, includeCommented: false } },
  });
  expect(saved.status).toBe(200);
});
afterEach(() => vi.unstubAllGlobals());

describe("daily learning", () => {
  it("keeps a GitHub lesson, its evidence and quiz usable in the feed and on refresh", async () => {
    const run = await request("briefing/generate", "POST");
    expect(run.data).toMatchObject({ status: "generated", addedPieces: 1 });
    expect(calls).toEqual(["claude-haiku-4-5-20251001", "claude-sonnet-4-6", "claude-haiku-4-5-20251001"]);
    const today = (await request("briefing/today")).data;
    const dated = (await request("briefing/" + today.briefing.briefing_date)).data;
    expect(dated.pieces[0]).toMatchObject({
      title: "Where connections wait",
      concepts: [{ name: "connection pooling", depth: 0 }],
      resources: [{ type: "web", label: "Manual" }],
    });
    expect(dated.pieces[0].content[0].value).toBe("A pool bounds database concurrency.");
    expect(dated.quiz).toMatchObject({
      concept: "connection pooling",
      conceptDepth: 0,
      question: "Where does a request wait?",
    });
    expect(dated.quiz).toEqual(today.quiz);
    const bill = await db.prepare("SELECT SUM(estimated_cost_usd) AS cost FROM usage_events").first();
    expect(bill.cost).toBeCloseTo(0.0175, 6);
    const assessed = await request("quiz/" + dated.quiz.id + "/answer", "POST", { answer: "On the pool queue." });
    expect(assessed.data).toMatchObject({ assessedDepth: 2.5, previousDepth: 0 });
    const after = (await request("briefing/today")).data;
    expect(after.quiz).toBeNull();
    expect(after.pieces[0].concepts[0].depth).toBe(2.5);
    const duplicate = await request("quiz/" + dated.quiz.id + "/answer", "POST", { answer: "Again." });
    expect(duplicate.status).toBe(409);
    const again = await request("briefing/generate", "POST");
    expect(again.data).toMatchObject({ addedPieces: 0, briefingId: run.data.briefingId });
    expect((await request("briefing/today")).data.pieces).toHaveLength(1);
  });

  it("uses only configured defaults and bills cached input and reasoning once", async () => {
    const openai = { ...bindings, ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "fixture" };
    const models = await request("models", "GET", undefined, openai);
    expect(models.data.defaults.teachingPiece).toBe("gpt-5-mini");
    const run = await request("briefing/generate", "POST", undefined, openai);
    expect(run.data).toMatchObject({ status: "generated", addedPieces: 1 });
    expect(calls).toEqual(["gpt-5-nano", "gpt-5-mini", "gpt-5-nano"]);
    const bill = await db.prepare("SELECT SUM(estimated_cost_usd) AS cost FROM usage_events").first();
    expect(bill.cost).toBeCloseTo(0.000567, 8);
  });

  it("doesn't let cron erase a manual briefing or bill twice", async () => {
    const first = await request("briefing/generate", "POST");
    const count = calls.length;
    await worker.scheduled({ cron: "0 5 * * *" } as ScheduledEvent, bindings, createExecutionContext());
    const after = await request("briefing/today");
    expect(after.data.briefing.id).toBe(first.data.briefingId);
    expect(after.data.pieces).toHaveLength(1);
    expect(calls.length).toBe(count);
  });

  it("honors a saved zero limit on both trigger paths and reports failure in the stream and bell", async () => {
    await request("settings", "PATCH", { budgetCapMonthly: 0 });
    await worker.scheduled({ cron: "0 5 * * *" } as ScheduledEvent, bindings, createExecutionContext());
    expect((await request("briefing/status")).data).toMatchObject({
      status: "failed",
      reason: "monthly_budget_exceeded",
    });
    const run = await request("briefing/generate", "POST");
    expect(run.data).toMatchObject({ status: "failed", reason: "monthly_budget_exceeded" });
    expect((await request("notifications")).data.notifications[0]).toMatchObject({
      status: "failed",
      body: "Monthly budget cap exceeded",
    });
    expect(calls).toHaveLength(0);
  });

  it("distinguishes nothing new from no configured model", async () => {
    await request("settings", "PATCH", { enabledSourceIds: [] });
    expect((await request("briefing/generate", "POST")).data).toMatchObject({
      status: "generated",
      addedPieces: 0,
      reason: "no_candidates",
    });
    expect((await request("notifications")).data.notifications[0].title).toBe("No new lessons today");
    const blocked = await request("briefing/generate", "POST", undefined, { ...bindings, ANTHROPIC_API_KEY: "" });
    expect(blocked.data).toMatchObject({ status: "failed", reason: "missing_provider" });
  });
});

// A selected model stayed in React state and the already-saved question appeared twice.
it("routes a chat override once and rejects unavailable models before saving", async () => {
  const id = (await request("chat/threads", "POST", {})).data.thread.id;
  const path = "chat/threads/" + id + "/messages";
  await db.prepare("UPDATE chat_threads SET title = 'Pool' WHERE id = ?").bind(id).run();
  const prompt = { content: "Where does it queue?", model: "gpt-5-mini" };
  expect((await request(path + "/stream", "POST", prompt)).status).toBe(400);
  expect((await request(path, "POST", { ...prompt, model: "unavailable" })).status).toBe(400);
  expect(await db.prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE thread_id = ?").bind(id).first("n")).toBe(0);
  const seen: any[] = [];
  vi.mocked(fetch).mockImplementation(async (_url, init) => {
    seen.push(JSON.parse(init!.body as string));
    return Response.json({
      choices: [{ message: { role: "assistant", content: "In the client." }, finish_reason: "stop" }],
      usage: { prompt_tokens: 100, completion_tokens: 10 },
    });
  });
  const result = await request(path, "POST", prompt, { ...bindings, OPENAI_API_KEY: "fixture" });
  expect(result.status).toBe(200);
  expect(seen).toHaveLength(1);
  expect(seen[0].model).toBe(prompt.model);
  expect(seen[0].messages.filter((m: any) => m.role === "user")).toEqual([{ role: "user", content: prompt.content }]);
});

// A personal deployment can use a single model provider and no corporate integrations.
it("reports health separately from optional connections", async () => {
  const config = { ...bindings, ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "fixture" };
  expect((await request("health", "GET", undefined, config)).data).toMatchObject({
    status: "ok",
    checks: { d1: "ok", llm: "ok" },
  });
  expect((await request("health", "GET", undefined, { ...config, OPENAI_API_KEY: "" })).data.status).toBe("degraded");
});

// A second tab may submit while the original request is blocked on GitHub.
// Keep the first fetch open to make the duplicate deterministic.
it("claims a single run while both the source and another tab are active", async () => {
  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const original = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementationOnce(async (url, init) => {
    entered();
    await gate;
    return original(url, init);
  });
  const owner = request("briefing/generate", "POST");
  await started;
  try {
    const duplicate = await request("briefing/generate", "POST");
    expect(duplicate.status).toBe(202);
    expect(duplicate.data.status).toBe("generating");
  } finally {
    release();
  }
  expect((await owner).data.addedPieces).toBe(1);
  expect(calls).toHaveLength(3);
  expect((await request("briefing/today")).data.pieces).toHaveLength(1);
});

// An unavailable grading provider must leave the question answerable.
it("releases a failed assessment and accepts a retry without recording a zero", async () => {
  await request("briefing/generate", "POST");
  const quiz = (await request("briefing/today")).data.quiz;
  const endpoint = "quiz/" + quiz.id + "/answer";
  const answer = { answer: "At the pool." };
  const failed = await request(endpoint, "POST", answer, { ...bindings, ANTHROPIC_API_KEY: "" });
  expect(failed.data.error).toBe("Assessment failed");
  const row = await db
    .prepare("SELECT status, assessed_depth, completed_at FROM calibration_quizzes WHERE id = ?")
    .bind(quiz.id)
    .first();
  expect(row).toMatchObject({ status: "pending", assessed_depth: null, completed_at: null });
  expect((await request(endpoint, "POST", answer)).data.assessedDepth).toBe(2.5);
});
