// A second tab used to pass the same monthly check while another model call
// was in flight. Run the real D1 admission SQL and stub only external services.
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { collection } from "../../src/shared/collection";
import type { ReaderUsage } from "../../src/shared/reader-sources";
import { reserveReaderCall } from "../../src/worker/db/reader-budget";
import worker from "../../src/worker/index";
import type { Env } from "../../src/worker/types";

const db = env.DB;
const owner = "owner@example.com";
const run = vi.fn();
const toMarkdown = vi.fn();
const bindings = {
  ...env,
  DB: db,
  AI: { run, toMarkdown },
  ENABLE_READER_AI: "true",
  BUDGET_CAP_MONTHLY: "20",
  PRIMER_AUTH_MODE: "dev-header",
  PRIMER_DEV_USER: owner,
} as unknown as Env;

async function call(path: string, body?: unknown, method = body ? "POST" : "GET", extra: Record<string, string> = {}) {
  const ctx = createExecutionContext();
  const response = await worker.fetch(
    new Request("https://primer.test/api/reader" + path, {
      method,
      headers: {
        "X-Primer-Dev-User": owner,
        ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...extra,
      },
      body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    }),
    bindings,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return response;
}
const change = (patch: object, headers?: Record<string, string>) => call("/usage", patch, "PATCH", headers);
const usage = async () => (await call("/usage")).json<ReaderUsage>();
const narrate = (headers?: Record<string, string>) => call("/audio/flight", undefined, "GET", headers);
const ask = async () =>
  (await call("/research", { id: crypto.randomUUID(), question: "How do birds fly?", audience: "general" })).json<{
    error?: string;
  }>();
function upload(name = "scan.png", type = "image/png") {
  const form = new FormData();
  form.set("file", new File(["sample"], name, { type }));
  return call("/import", form);
}
let userId: string;
beforeEach(async () => {
  await db.prepare("DELETE FROM users").run();
  run.mockReset();
  toMarkdown.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ title: "Flight", extract: collection[0].body, revision: 456 })),
  );
  bindings.ENABLE_READER_AI = "true";
  await usage();
  userId = (await db.prepare("SELECT id FROM users WHERE email=?").bind(owner).first<{ id: string }>())!.id;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it("caps inherited settings and rejects an over-limit, partial-cent or unauthorized update", async () => {
  expect(await usage()).toMatchObject({ maximum: 20, limit: 20, paused: false });
  for (const limit of [20.01, -1, 0.001]) expect((await change({ limit })).status).toBe(400);
  expect((await change({ paused: true }, { "X-Primer-Dev-User": "neighbor@example.com" })).status).toBe(403);
  expect((await change({ paused: true, limit: 2 })).status).toBe(400);
  expect((await change({ limit: 1.23 })).status).toBe(200);
  expect(await usage()).toMatchObject({ limit: 1.23, paused: false });
});
it("admits only one overlapping request and never double-refunds a hold", async () => {
  await change({ limit: 0.01 });
  const take = () => reserveReaderCall(bindings, userId, { operation: "reader_write", model: "test", costUsd: 0.006 });
  const attempts = await Promise.all(Array.from({ length: 8 }, take));
  expect(attempts.filter(Boolean)).toHaveLength(1);
  expect(await usage()).toMatchObject({ held: 0.006, estimated: 0.006 });
  const hold = attempts.find(Boolean)!;
  await hold.settle(0.002);
  await hold.settle(0.001);
  expect(await usage()).toMatchObject({ held: 0, estimated: 0.002 });
  expect(await take()).toBeTruthy();
  expect(await take()).toBeNull();
});
it("counts earlier usage, admits an exact fit and resets at the UTC month boundary", async () => {
  await change({ limit: 0.01 });
  const take = () => reserveReaderCall(bindings, userId, { operation: "reader_check", model: "test", costUsd: 0.005 });
  await db
    .prepare(
      "INSERT INTO usage_events(id,user_id,operation,modality,provider,model,estimated_cost_usd) VALUES ('old',?,'legacy','text','workers-ai','test',0.005)",
    )
    .bind(userId)
    .run();
  expect(await take()).toBeTruthy();
  expect(await take()).toBeNull();
  await db
    .prepare("UPDATE usage_events SET created_at=datetime('now','start of month','-1 second') WHERE user_id=?")
    .bind(userId)
    .run();
  expect(await usage()).toMatchObject({ estimated: 0, held: 0 });
  expect(await take()).toBeTruthy();
});
it("holds the cost of a failing call before dispatch and blocks a competing tab", async () => {
  await change({ limit: 0.01 });
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  let start!: () => void;
  const entered = new Promise<void>((resolve) => {
    start = resolve;
  });
  run.mockImplementationOnce(async () => {
    start();
    await waiting;
    throw Error("Timeout");
  });
  const first = ask();
  await entered;
  try {
    expect((await usage()).held).toBeGreaterThan(0.005);
    expect((await ask()).error).toContain("monthly limit");
    expect(run).toHaveBeenCalledTimes(1);
  } finally {
    release();
    await first;
  }
  expect((await usage()).held).toBeGreaterThan(0.005);
  expect((await ask()).error).toContain("monthly limit");
  expect(run).toHaveBeenCalledTimes(1);
});
it("rechecks the emergency switch between research stages", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      await change({ paused: true });
      return Response.json({ title: "Flight", extract: collection[0].body, revision: 456 });
    }),
  );
  run.mockResolvedValueOnce({
    response: { topics: ["Flight"], appropriate: true },
    usage: { prompt_tokens: 300, completion_tokens: 50 },
  });
  expect((await ask()).error).toContain("paused");
  expect(run).toHaveBeenCalledTimes(1);
  expect(await usage()).toMatchObject({ paused: true, held: 0 });
  expect((await usage()).estimated).toBeGreaterThan(0);
});
it("bounds concurrent narration starts, even across client timezones, with a single cost entry per play", async () => {
  run.mockImplementation(async () => new ArrayBuffer(4));
  const results = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      call("/audio/flight?level=simple", undefined, "GET", {
        "X-Client-Timezone": i % 2 ? "Pacific/Kiritimati" : "Pacific/Honolulu",
      }),
    ),
  );
  expect(results.filter((r) => r.status === 200)).toHaveLength(10);
  expect(results.filter((r) => r.status === 429)).toHaveLength(2);
  for (const r of results) await r.arrayBuffer();
  expect(await usage()).toMatchObject({ narrations: 10, narrationLimit: 10, held: 0 });
  const rows = await db
    .prepare("SELECT COUNT(*) AS n, SUM(audio_chars) AS chars FROM usage_events WHERE user_id=?")
    .bind(userId)
    .first<{ n: number; chars: number }>();
  expect(rows?.n).toBe(10);
  expect((await usage()).estimated).toBeCloseTo((rows!.chars * 0.015) / 1000, 5);
  await db.prepare("UPDATE usage_events SET created_at=datetime('now','-1 day') WHERE user_id=?").bind(userId).run();
  expect((await usage()).narrations).toBe(0);
  const renewed = await narrate();
  expect(renewed.status).toBe(200);
  await renewed.arrayBuffer();
});
it("never narrates probes, prefetches or cross-site embeds", async () => {
  expect((await call("/audio/flight", undefined, "HEAD")).status).toBe(403);
  expect((await narrate({ "Sec-Purpose": "prefetch" })).status).toBe(403);
  expect((await narrate({ "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
  expect(run).not.toHaveBeenCalled();
  expect((await usage()).narrations).toBe(0);
});
it.each([
  "paused",
  "disabled",
  "zero",
])("blocks every cloud modality with %s AI while still allowing reading", async (mode) => {
  if (mode === "disabled") bindings.ENABLE_READER_AI = "false";
  else if (mode === "paused") {
    await change({ paused: true });
    await change({ limit: 2.5 });
    expect(await usage()).toMatchObject({ paused: true, limit: 2.5 });
  } else await change({ limit: 0 });
  expect((await ask()).error).toBeTruthy();
  expect((await narrate()).status).toBe(429);
  for (const [file, type] of [
    ["lesson.pdf", "application/pdf"],
    ["scan.png", "image/png"],
    ["clip.mp3", "audio/mpeg"],
  ])
    expect((await upload(file, type)).status).toBe(mode === "disabled" ? 403 : 429);
  expect(run).not.toHaveBeenCalled();
  expect(toMarkdown).not.toHaveBeenCalled();
  expect(await usage()).toMatchObject({ estimated: 0, held: 0, narrations: 0 });
  expect((await call("")).status).toBe(200);
  if (mode === "paused") {
    expect(await (await call("")).json()).toMatchObject({ aiPaused: true });
    await change({ paused: false });
    expect(await usage()).toMatchObject({ paused: false, limit: 2.5 });
    run.mockResolvedValueOnce(new ArrayBuffer(4));
    expect((await narrate()).status).toBe(200);
    expect(run).toHaveBeenCalled();
  }
});
it("checks file costs before conversion and reconciles reports without recording a second event", async () => {
  await change({ limit: 0.01 });
  expect((await upload()).status).toBe(429);
  expect(run).not.toHaveBeenCalled();
  await change({ limit: 5 });
  run.mockResolvedValueOnce({ response: "leaf", usage: { prompt_tokens: 400, completion_tokens: 100 } });
  expect(await (await upload()).json()).toMatchObject({ text: "leaf" });
  expect(await usage()).toMatchObject({ held: 0, estimated: 0.00007 });
  toMarkdown.mockResolvedValueOnce({ format: "markdown", data: "paper" });
  expect(await (await upload("paper.pdf", "application/pdf")).json()).toMatchObject({ text: "paper" });
  expect(await usage()).toMatchObject({ held: 0, estimated: 0.00007 });
  run.mockResolvedValueOnce({ text: "a garden", transcription_info: { duration: 60 } });
  await (await upload("clip.mp3", "audio/mpeg")).json();
  expect((await usage()).estimated).toBeCloseTo(0.000583, 6);
  run.mockResolvedValueOnce({ response: "no meter" });
  await (await upload()).json();
  expect((await usage()).held).toBeGreaterThan(0);
});

it.each([
  { internalCode: 4006 },
  { code: 3036 },
  new Error("You have used up your daily free allocation of 10,000 neurons."),
])("remembers explicit provider refusals until the next UTC day, without a charge", async (failure) => {
  run.mockRejectedValueOnce(failure);
  expect((await ask()).error).toMatch(/Cloudflare.*00:00 UTC/);
  expect(await usage()).toMatchObject({
    held: 0,
    estimated: 0,
    research: 1,
    researchFailed: 1,
    cloudflareLimited: true,
    resetsAt: expect.stringMatching(/T00:00:00Z$/),
  });
  expect((await ask()).error).toMatch(/Cloudflare/);
  expect((await narrate()).status).toBe(429);
  expect((await upload()).status).toBe(429);
  expect(run).toHaveBeenCalledTimes(1);
  expect((await usage()).research).toBe(1);
  await db.prepare("UPDATE usage_events SET created_at=datetime('now','-1 day') WHERE user_id=?").bind(userId).run();
  await db.prepare("UPDATE reading_requests SET day=date('now','-1 day') WHERE user_id=?").bind(userId).run();
  expect(await usage()).toMatchObject({ research: 0, cloudflareLimited: false });
  run.mockResolvedValueOnce({
    response: { appropriate: true, topics: [] },
    usage: { prompt_tokens: 30, completion_tokens: 5 },
  });
  expect((await ask()).error).toContain("No usable public topic");
  expect(run).toHaveBeenCalledTimes(2);
});

it.each([
  new Error("3040: no capacity"),
  { code: 429 },
  new Error("Timeout"),
])("doesn't blame the topic, leak details or forgive an ambiguous failure", async (failure) => {
  run.mockRejectedValueOnce(failure);
  expect((await ask()).error).toBe("Cloudflare AI couldn’t finish this request. Try again later.");
  expect(await usage()).toMatchObject({
    cloudflareLimited: false,
    research: 1,
    researchFailed: 1,
    held: expect.any(Number),
  });
  expect((await usage()).held).toBeGreaterThan(0);
  expect(run).toHaveBeenCalledTimes(1);
});
it("a malformed plan containing a quota code cannot disable AI", async () => {
  run.mockResolvedValueOnce({ response: "4006: used up your daily free allocation of 10,000 neurons" });
  expect((await ask()).error).toContain("finish planning");
  expect(await usage()).toMatchObject({ cloudflareLimited: false });
  expect((await usage()).held).toBeGreaterThan(0);
});
it("a refusal on an image import also protects the next lesson", async () => {
  run.mockRejectedValueOnce(new Error("3036: account limited"));
  expect(await (await upload()).json()).toMatchObject({ error: expect.stringContaining("Cloudflare") });
  expect((await ask()).error).toMatch(/Cloudflare/);
  expect(await usage()).toMatchObject({ cloudflareLimited: true, research: 0, held: 0 });
  expect(run).toHaveBeenCalledTimes(1);
});
