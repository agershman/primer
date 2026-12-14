// The reader has no public mode. A second tab, a different user, an
// ungrounded answer, or a retry must not change the wrong person's shelf.
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { collection } from "../../src/shared/collection";
import { emptyShelf, type ReaderData } from "../../src/shared/reading";
import worker from "../../src/worker/index";
import { personalFetch } from "../../src/worker/personal";
import type { Env } from "../../src/worker/types";

const db = env.DB;
const run = vi.fn();
const owner = "owner@example.com";
const bindings = {
  ...env,
  DB: db,
  AI: { run },
  ENABLE_READER_AI: "true",
  PRIMER_AUTH_MODE: "dev-header",
  PRIMER_DEV_USER: owner,
} as unknown as Env;
async function request<T = ReaderData>(path = "", body?: unknown, email = owner) {
  const ctx = createExecutionContext();
  const req = new Request("https://primer.test/api/reader" + path, {
    method: body ? "POST" : "GET",
    headers: { "X-Primer-Dev-User": email, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const response = await worker.fetch(req, bindings, ctx);
  const data = await response.json<T>();
  await waitOnExecutionContext(ctx);
  return { status: response.status, data };
}
const stored = {
  ...emptyShelf,
  notes: [{ id: "excerpt", added: "2026-03-01", until: null, purpose: "reference", text: collection[0].body }],
};
const inputs = () => ({ id: crypto.randomUUID(), question: "How does shutter speed work?", audience: "general" });
const approved = { supported: true, relevant: true, safe: true, sources: [1] };
function answers(...responses: unknown[]) {
  for (const response of responses)
    run.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify(response) } }],
      usage: { prompt_tokens: 230, completion_tokens: 132 },
    });
}
beforeEach(async () => {
  await db.prepare("DELETE FROM users").run();
  run.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ title: "Shutter speed", extract: collection[0].body, revision: 123 })),
  );
});
afterEach(() => vi.unstubAllGlobals());

it("rejects incomplete Access configs, missing identity on content and assets, and cross-origin writes", async () => {
  const ctx = createExecutionContext();
  const config = {
    ...bindings,
    PRIMER_AUTH_MODE: "cloudflare-access",
    PRIMER_DEV_USER: undefined,
    ALLOWED_EMAILS: owner,
    CF_ACCESS_AUD: "primer",
    CF_ACCESS_TEAM_DOMAIN: "example.cloudflareaccess.com",
    ASSETS: { fetch: vi.fn() },
  } as unknown as Env;
  const root = "https://primer.test";
  expect((await personalFetch(new Request(root), bindings, ctx)).status).toBe(503);
  for (const path of ["/", "/fieldnotes.webp", "/api/reader", "/work"]) {
    const res = await personalFetch(new Request(root + path), config, ctx);
    expect(res.status).toBe(401);
  }
  expect(config.ASSETS?.fetch).not.toHaveBeenCalled();
  const res = await personalFetch(
    new Request(root + "/api/reader/state", { method: "POST", headers: { origin: "https://elsewhere.test" } }),
    config,
    ctx,
  );
  expect(res.status).toBe(403);
});
it("isolates user notes and rejects stale and invalid changes", async () => {
  expect((await request()).data.revision).toBe(0);
  for (const revision of [0, 1]) {
    const payload = { revision, state: stored };
    expect((await request("/state", payload)).data.revision).toBe(revision + 1);
    expect((await request("/state", payload)).status).toBe(409);
  }
  expect((await request("/state", { revision: 2, state: { ...stored, level: "invalid" } })).status).toBe(400);
  expect((await request()).data.state).toEqual(stored);
  expect((await request("", undefined, "other@example.com")).data.state).toEqual(emptyShelf);
});
it("stores a checked public lesson with a real revision link and charges a request only once", async () => {
  answers({ topics: ["Shutter speed"], appropriate: true }, collection[0], approved);
  const q = inputs();
  const res = await request<{ lesson?: ReaderData["lessons"][number] }>("/research", q);
  expect(res.data.lesson?.sources).toEqual([
    { label: "Wikipedia · Shutter speed", url: "https://en.wikipedia.org/w/index.php?oldid=123" },
  ]);
  expect((await request()).data.lessons).toHaveLength(1);
  expect((await request("", undefined, "other@example.com")).data.lessons).toEqual([]);
  expect((await request<{ error: string }>("/research", q)).data.error).toMatch(/Already submitted/);
  expect(run).toHaveBeenCalledTimes(3);
});
it("does not fall back to public lookup for a missing, private or foreign passage", async () => {
  await request("/state", { revision: 0, state: stored });
  run.mockResolvedValueOnce({ response: collection[0] });
  run.mockResolvedValueOnce({ response: approved });
  const q = { ...inputs(), noteId: "excerpt" };
  expect((await request("/research", q, "other@example.com")).status).toBe(400);
  expect((await request("/research", { ...q, noteId: "absent" })).status).toBe(400);
  await request("/research", q);
  const [lesson] = (await request()).data.lessons;
  expect(lesson.passage).toBe(collection[0].body);
  expect(lesson.sources).toEqual([]);
  expect(run).toHaveBeenCalledTimes(2);
  expect(fetch).not.toHaveBeenCalled();
});
it.each([
  { ...approved, safe: false },
  { ...approved, relevant: false },
  { ...approved, supported: false },
  { ...approved, sources: [2] },
])("discards drafts when evidence or relevance fails %o", async (verdict) => {
  answers({ topics: ["Shutter speed"], appropriate: true }, collection[0], verdict);
  const res = await request<{ error: string }>("/research", inputs());
  expect(res.data.error).toContain("source check");
  expect((await request()).data.lessons).toHaveLength(0);
});
it("does not run inference after a young reader preference, even with an adult request", async () => {
  await request("/state", { revision: 0, state: { ...emptyShelf, audience: "young" } });
  expect((await request("/research", { ...inputs(), audience: "adult" })).status).toBe(403);
  expect(run).not.toHaveBeenCalled();
});
it("bounds failed research and declines when no references are found", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("no", { status: 404 })),
  );
  for (let i = 0; i < 10; i++) {
    answers({ topics: ["Missing"], appropriate: true });
    const reply = await request<{ error: string }>("/research", inputs());
    expect(reply.data.error).toContain("reference material");
  }
  const last = await request<{ error: string }>("/research", inputs());
  expect(last.data.error).toMatch(/ten research requests/);
  expect(run).toHaveBeenCalledTimes(10);
  expect((await request()).data.lessons).toHaveLength(0);
});
