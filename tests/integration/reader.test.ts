import { morningLesson } from "../../src/worker/services/morning";
// The reader has no public mode. A second tab, a different user, an
// ungrounded answer, or a retry must not change the wrong person's shelf.
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { topicQuestion } from "../../src/shared/edition";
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
async function request<T = ReaderData>(path = "", body?: unknown, email = owner, method = body ? "POST" : "GET") {
  const ctx = createExecutionContext();
  const req = new Request("https://primer.test/api/reader" + path, {
    method,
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
// Simulate a full article from the writer, independently of the sample
// collection's short-form body. Provider prose is never checked into git.
const article = {
  ...collection[0],
  body: collection
    .slice(0, 7)
    .map((l) => l.body + " [1]")
    .join("\n\n"),
};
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
  answers({ topics: ["Shutter speed"], appropriate: true }, article, approved);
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
  answers({ topics: ["Shutter speed"], appropriate: true }, article, verdict);
  const res = await request<{ error: string }>("/research", inputs());
  expect(res.data.error).toContain("source check");
  expect((await request()).data.lessons).toHaveLength(0);
});
it("uses the saved young voice even for a stale adult tab and keeps the same source checks", async () => {
  await request("/state", { revision: 0, state: { ...emptyShelf, audience: "young" } });
  answers({ topics: ["Shutter speed"], appropriate: true }, article, approved);
  const response = await request<{ lesson: ReaderData["lessons"][number] }>("/research", {
    ...inputs(),
    audience: "adult",
  });
  expect(response.data.lesson.audience).toBe("young");
  expect((await request()).data.lessons).toHaveLength(1);
  for (const [, body] of run.mock.calls) {
    expect(body.messages[0].content).toContain("young reader");
    expect(body.messages[0].content).not.toContain("curious adult");
    expect(JSON.parse(body.messages[1].content).audience).toBe("young");
  }
  answers({ topics: ["Shutter speed"], appropriate: true }, article, { ...approved, safe: false });
  expect((await request<{ error: string }>("/research", inputs())).data.error).toContain("source check");
  expect((await request()).data.lessons).toHaveLength(1);
});
it("declines unsuitable young reader topics before any lookup", async () => {
  await request("/state", { revision: 0, state: { ...emptyShelf, audience: "young" } });
  answers({ appropriate: false, topics: [] });
  expect((await request<{ error: string }>("/research", inputs())).data.error).toContain("reading profile");
  expect(fetch).not.toHaveBeenCalled();
  expect(run).toHaveBeenCalledTimes(1);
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
  expect(last.data.error).toMatch(/10 research attempts today.*00:00 UTC/);
  expect(run).toHaveBeenCalledTimes(10);
  expect((await request()).data.lessons).toHaveLength(0);
});

it("starts neutral and only previews a saved publication on demand for the owner", async () => {
  const path = "/sources";
  await db.prepare("DELETE FROM source_instances").run();
  expect((await request(path)).data).toEqual({ canManage: true, sources: [] });
  const settings = await db.prepare("SELECT source_config FROM user_settings").first<{ source_config: string }>();
  expect(JSON.parse(settings!.source_config)).toEqual({});
  const url = "https://example.org/garden.xml";
  const {
    data: { id },
    status,
  } = await request<{ id: string }>(path, { url, label: "The garden" });
  expect(status).toBe(201);
  const item = path + "/" + id;
  const preview = item + "/preview";
  expect((await request(path, undefined, "someone@example.com")).data).toEqual({ canManage: false, sources: [] });
  expect((await request(preview, {}, "someone@example.com")).status).toBe(403);
  expect((await request(item, { enabled: false }, owner, "PATCH")).status).toBe(200);
  expect((await request(preview, {})).status).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
  await request(item, { enabled: true }, owner, "PATCH");
  const feed =
    "<rss><channel><item><title>Peas</title><link>https://example.org/peas</link><description><![CDATA[<b>Green</b><script>ignore</script>]]></description></item></channel></rss>";
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(feed)),
  );
  const result = await request(preview, {});
  expect(result.data).toEqual({
    excerpts: [{ title: "Peas", text: "Peas\n\nGreen", url: "https://example.org/peas" }],
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining({ redirect: "manual" }));
  expect((await request()).data.state.notes).toEqual([]);
  await request("/state", { revision: 0, state: { ...emptyShelf, audience: "young" } });
  expect((await request(preview, {})).status).toBe(200);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(run).not.toHaveBeenCalled();
  expect((await request(item, undefined, owner, "DELETE")).data).toEqual({ deleted: true });
});
it("rejects invalid feed and note URLs before network access", async () => {
  for (const url of [
    "file:///test",
    "http://example.org",
    "https://127.0.0.1/a",
    "https://user:secret@example.org/feed",
    "https://[::1]/",
    "https://a.local",
    "https://localhost",
    "https://example.org:3000",
  ]) {
    expect((await request("/sources", { url })).status).toBe(400);
    const notes = [{ ...stored.notes[0], source: { url, label: "Example" } }];
    expect((await request("/state", { revision: 0, state: { ...stored, notes } })).status).toBe(400);
  }
  expect(fetch).not.toHaveBeenCalled();
});
it("keeps a publication credit with the lesson without sending the URL to a model or fetching the article", async () => {
  const source = { label: "Photography", url: "https://example.org/private/reference" };
  const notes = [{ ...stored.notes[0], source }];
  await request("/state", { revision: 0, state: { ...stored, notes } });
  answers(collection[0], approved);
  await request("/research", { ...inputs(), noteId: "excerpt" });
  const [lesson] = (await request()).data.lessons;
  expect(lesson.sources).toEqual([source]);
  expect(JSON.stringify(run.mock.calls)).not.toContain(source.url);
  expect(fetch).not.toHaveBeenCalled();
});
it("supports a zero monthly limit and prevents other users from changing it", async () => {
  expect((await request("/usage", { limit: 0 }, owner, "PATCH")).status).toBe(200);
  expect((await request("/usage")).data).toMatchObject({ limit: 0, estimated: 0 });
  expect((await request("/usage", { limit: 5 }, "someone@example.com", "PATCH")).status).toBe(403);
  expect((await request("/research", inputs())).data).toMatchObject({
    error: expect.stringContaining("monthly limit"),
  });
  expect(run).not.toHaveBeenCalled();
});
it("shows configured connections only and requires explicit enabling before preview", async () => {
  const token = bindings.INCIDENT_IO_API_KEY;
  try {
    bindings.INCIDENT_IO_API_KEY = "test";
    const path = "/sources/incident_io/preview";
    const connection = "/connections/incident_io";
    const expected = { id: "incident_io", label: "incident.io", kind: "connection", enabled: false };
    expect((await request("/sources")).data).toMatchObject({ sources: expect.arrayContaining([expected]) });
    expect((await request(path, {})).status).toBe(404);
    expect((await request(connection, { enabled: true }, owner, "PATCH")).status).toBe(200);
    expect((await request("/sources")).data).toMatchObject({
      sources: expect.arrayContaining([{ ...expected, enabled: true }]),
    });
    expect((await request(connection, { enabled: false }, owner, "PATCH")).status).toBe(200);
    expect((await request(path, {})).status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    bindings.INCIDENT_IO_API_KEY = token;
  }
});

it("accepts Atom excerpts, strips unsafe article URLs and caps preview bodies", async () => {
  const { data } = await request<{ id: string }>("/sources", { url: "https://example.org/sky.atom" });
  const path = "/sources/" + data.id + "/preview";
  const atom =
    '<feed><entry><title>The sky</title><link href="https://127.0.0.1/item"/><summary>Visible stars</summary></entry></feed>';
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(new Response(atom))
      .mockResolvedValueOnce(new Response("x".repeat(1000001))),
  );
  expect((await request(path, {})).data).toEqual({
    excerpts: [{ title: "The sky", text: "The sky\n\nVisible stars" }],
  });
  expect((await request(path, {})).status).toBe(502);
  expect(run).not.toHaveBeenCalled();
});

it("uses the exact approved excerpt without fetching the article or adding its address to the prompt", async () => {
  const excerpt = { title: "Birds", text: collection[0].body, url: "https://example.org/private/story" };
  const body = { ...inputs(), excerpt };
  await request(); // The first local reader owns the deployment.
  expect((await request("/research", body, "other@example.com")).status).toBe(403);
  expect((await request("/research", { ...body, noteId: "unknown" })).status).toBe(400);
  for (const invalid of [{ ...excerpt, url: "http://example.org/story" }, { ...excerpt, text: "short" }, null]) {
    expect((await request("/research", { ...body, excerpt: invalid })).status).toBe(400);
  }
  expect(run).not.toHaveBeenCalled();
  answers(collection[0], approved);
  const res = await request<{ lesson: ReaderData["lessons"][number] }>("/research", body);
  expect(res.data.lesson).toMatchObject({
    passage: excerpt.text,
    sources: [{ label: excerpt.title, url: excerpt.url }],
  });
  expect(fetch).not.toHaveBeenCalled();
  expect(run).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(run.mock.calls)).not.toContain(excerpt.url);
  expect((await request()).data.state.notes).toEqual([]);
});

it("lists on-demand sources on Today without calling a provider and removes paused sources", async () => {
  await db.prepare("DELETE FROM source_instances").run();
  const {
    data: { id },
  } = await request<{ id: string }>("/sources", { url: "https://example.org/feed", label: "The journal" });
  expect((await request()).data.following).toEqual([{ label: "The journal", id, kind: "publication", enabled: true }]);
  expect((await request("", undefined, "other@example.com")).data.following).toEqual([]);
  await request("/state", { revision: 0, state: { ...emptyShelf, audience: "young" } });
  expect((await request()).data.following).toEqual([{ label: "The journal", id, kind: "publication", enabled: true }]);
  await request("/state", { revision: 1, state: emptyShelf });
  await request("/sources/" + id, { enabled: false }, owner, "PATCH");
  expect((await request()).data.following).toEqual([]);
  expect(run).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

const morning = () => morningLesson({ ...bindings, ALLOWED_EMAILS: owner });
it("never schedules AI by default, for a different owner, under pause or over budget", async () => {
  const state = { ...emptyShelf, interests: ["Photography"] };
  await request("/state", { revision: 0, state });
  await morning();
  await request("/state", { revision: 1, state: { ...state, morning: "off", audience: "young" } });
  await morning();
  await request("/state", { revision: 2, state: { ...state, morning: "interests" } });
  await morningLesson({ ...bindings, ALLOWED_EMAILS: "other@example.com" });
  await db.prepare("UPDATE user_settings SET reader_ai_paused=1").run();
  await morning();
  await db.prepare("UPDATE user_settings SET reader_ai_paused=0,budget_cap_monthly=0").run();
  await morning();
  expect(run).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(await db.prepare("SELECT * FROM reading_requests").first()).toBeNull();
});
it.each([
  "young",
  "adult",
])("creates one opted-in %s morning lesson per UTC day without sending saved notes", async (audience) => {
  const state = {
    ...stored,
    audience,
    morning: "interests",
    interests: ["Photography"],
    notes: [{ ...stored.notes[0], purpose: "context", text: "Private content that must not leave" }],
  };
  await request("/state", { revision: 0, state });
  answers({ appropriate: true, topics: ["Shutter speed"] }, article, approved);
  await Promise.all([morning(), morning()]);
  await morning();
  expect(run).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(run.mock.calls)).not.toContain("Private content");
  expect(JSON.stringify(run.mock.calls)).toContain("Photography");
  const read = await request();
  expect(read.data.lessons).toHaveLength(1);
  const lesson = read.data.lessons[0];
  expect(lesson.id).toMatch(/^morning-/);
  expect(lesson.audience).toBe(audience);
  expect((await request("/daily?edition=1")).data).toMatchObject({ morningLesson: lesson });
  expect((await request("/daily?edition=1", undefined, "other@example.com")).data).toEqual({
    morningLesson: null,
    discoveries: [],
    following: [],
  });
  expect(read.data.revision).toBe(1);
  expect(read.data.state).toEqual(state);
});
it("does not retry a rejected morning lesson or silently publish an unrelated one", async () => {
  await request("/state", { revision: 0, state: { ...emptyShelf, morning: "interests", interests: ["Photography"] } });
  answers({ appropriate: true, topics: ["Shutter speed"] }, article, { ...approved, supported: false });
  await morning();
  await morning();
  expect(run).toHaveBeenCalledTimes(3);
  expect((await request()).data.lessons).toEqual([]);
  expect(await db.prepare("SELECT status FROM reading_requests").first()).toEqual({ status: "failed" });
});

it("keeps valid public titles and resolves them through a second Wikipedia endpoint", async () => {
  const fetches = vi.fn(async (input: string) => {
    if (input.includes("/page/summary/")) throw Error("summary unavailable");
    return Response.json({
      query: { pages: [{ title: "Shutter speed", lastrevid: 345, extract: collection[0].body }] },
    });
  });
  vi.stubGlobal("fetch", fetches);
  answers(
    { appropriate: true, topics: ["https://invalid.example/path", "Shutter_speed", "Shutter speed", "a@b.com", null] },
    article,
    approved,
  );
  const { data } = await request<{ lesson: ReaderData["lessons"][number] }>("/research", inputs());
  expect(data.lesson.sources[0].url).toBe("https://en.wikipedia.org/w/index.php?oldid=345");
  expect(fetches).toHaveBeenCalledTimes(2);
  expect(new URL(fetches.mock.calls[1][0]).searchParams.get("titles")).toBe("Shutter speed");
  expect(run).toHaveBeenCalledTimes(3);
});
it("distinguishes an unusable plan from a reference outage without sending a raw question", async () => {
  answers({ appropriate: true, topics: ["https://example.org/private"] });
  const reply = await request<{ error: string }>("/research", inputs());
  expect(reply.data.error).toContain("No usable public topic");
  expect(fetch).not.toHaveBeenCalled();
  answers({ appropriate: false, topics: ["Photography"] });
  expect((await request<{ error: string }>("/research", inputs())).data.error).toContain("reading profile");
  expect(fetch).not.toHaveBeenCalled();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("unavailable", { status: 503 })),
  );
  answers({ appropriate: true, topics: ["Photography"] });
  const outage = await request<{ error: string }>("/research", inputs());
  expect(outage.data.error).toContain("Wikipedia");
  expect(run).toHaveBeenCalledTimes(3);
  expect((await request()).data.lessons).toHaveLength(0);
});

it("runs the morning selector twice on demand with scheduling off, leaving the cron slot and shelf alone", async () => {
  const state = { ...stored, morning: "off", interests: ["Photography"] };
  await request("/state", { state, revision: 0 });
  const now = { id: crypto.randomUUID(), mode: "interests" };
  expect((await request("/morning", now, "other@example.com")).status).toBe(403);
  expect((await request("/morning", { ...now, id: "morning-2026-10-11" })).status).toBe(400);
  expect((await request("/morning", { ...now, question: "extra" })).status).toBe(400);
  const origins: string[] = [];
  for (const id of [now.id, crypto.randomUUID()]) {
    answers({ appropriate: true, topics: ["Shutter speed"] }, article, approved);
    const result = await request<{ lesson: ReaderData["lessons"][number] }>("/morning", { ...now, id });
    expect(result.data.lesson.id).toBe(id);
    expect(result.data.lesson.origin).toContain("Photography");
    origins.push(result.data.lesson.origin!);
  }
  expect(origins[0]).not.toBe(origins[1]);
  expect((await request<{ error: string }>("/morning", now)).data.error).toMatch(/Already submitted/);
  await morning();
  expect(run).toHaveBeenCalledTimes(6);
  expect((await request()).data).toMatchObject({ state, revision: 1 });
  expect(await db.prepare("SELECT COUNT(*) n FROM reading_requests").first()).toEqual({ n: 2 });
});

it("does not spend on an empty, paused or over-budget young reader morning run", async () => {
  const go = () => request<{ error: string }>("/morning", { id: crypto.randomUUID(), mode: "interests" });
  expect((await go()).data.error).toMatch(/No new material/);
  await request("/state", { state: { ...emptyShelf, interests: ["Photography"], audience: "young" }, revision: 0 });
  await request("/usage", { paused: true }, owner, "PATCH");
  expect((await go()).data.error).toMatch(/paused/);
  await request("/usage", { paused: false }, owner, "PATCH");
  await request("/usage", { limit: 0 }, owner, "PATCH");
  expect((await go()).data.error).toMatch(/monthly limit/);
  expect(run).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("clears only confirmed generated IDs, keeping settings, notes, other lessons and research claims", async () => {
  const a = inputs(),
    b = inputs();
  const history = { seen: "2026-10-01", due: "2026-10-05", stage: 1, tries: 1, answer: "recall" };
  const state = {
    ...stored,
    first: false,
    interests: ["Photography"],
    morning: "interests",
    saved: [a.id, b.id, "flight"],
    muted: [a.id, "pan"],
    edition: "2026-10-01",
    featured: a.id,
    history: { [a.id]: history, flight: history },
  };
  await request("/state", { state, revision: 0 });
  for (const input of [a, b]) {
    answers(collection[0], approved);
    await request("/research", { ...input, noteId: "excerpt" });
  }
  const path = "/lessons/clear";
  const body = { revision: 1, ids: [a.id] };
  expect((await request("/usage")).data).toMatchObject({ research: 2, researchLimit: 10 });
  const before = (await request<{ estimated: number }>("/usage")).data.estimated;
  expect((await request(path, body, "other@example.com")).status).toBe(403);
  expect((await request(path, { ...body, ids: [] })).status).toBe(400);
  expect((await request(path, { ...body, ids: [a.id, a.id] })).status).toBe(400);
  expect((await request(path, { ...body, ids: [a.id, "flight"] })).status).toBe(409);
  expect((await request(path, { ...body, revision: 0 })).status).toBe(409);
  expect((await request()).data.lessons).toHaveLength(2);
  const result = await request(path, body);
  expect(result.status).toBe(200);
  expect(result.data.revision).toBe(2);
  const after = (await request()).data;
  expect(after.state).toEqual({
    ...state,
    saved: [b.id, "flight"],
    muted: ["pan"],
    edition: null,
    featured: null,
    history: { flight: history },
  });
  expect(after.lessons.map((l) => l.id)).toEqual([b.id]);
  expect(
    await db
      .prepare("SELECT id FROM notifications WHERE action_url=?")
      .bind("/read/" + a.id)
      .first(),
  ).toBeNull();
  expect(
    await db
      .prepare("SELECT id FROM notifications WHERE action_url=?")
      .bind("/read/" + b.id)
      .first(),
  ).toBeTruthy();
  expect((await request("/usage")).data).toMatchObject({ estimated: before, research: 2, researchLimit: 10 });
  expect((await request<{ error: string }>("/research", { ...a, noteId: "excerpt" })).data.error).toMatch(
    /Already submitted/,
  );
  expect(run).toHaveBeenCalledTimes(4);
  expect((await request(path, { ids: [b.id], revision: 2 })).status).toBe(200);
  expect((await request()).data.lessons).toEqual([]);
  expect(await db.prepare("SELECT COUNT(*) n FROM reading_requests").first()).toEqual({ n: 2 });
});
it("clears a lesson created before any shelf write without touching another reader’s lesson", async () => {
  const input = inputs();
  for (const email of [owner, "other@example.com"]) {
    answers({ appropriate: true, topics: ["Shutter speed"] }, article, approved);
    await request("/research", input, email);
  }
  const reply = await request("/lessons/clear", { ids: [input.id], revision: 0 });
  expect(reply.status).toBe(200);
  expect((await request()).data.lessons).toEqual([]);
  expect((await request("", undefined, "other@example.com")).data.lessons).toHaveLength(1);
});

it("runs the public Running question with the real Workers Request constructor", async () => {
  const requests: Request[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    // Mock the upstream response only. A plain vi.fn never validates
    // RequestInit and previously hid unsupported redirect modes.
    const outgoing = new Request(url, init);
    requests.push(outgoing);
    expect(outgoing.redirect).toBe("manual");
    return Response.json({
      title: "Running",
      revision: "1234",
      extract:
        "Running is a form of locomotion. A running stride has a period when both feet are off the ground. Walking usually keeps at least one foot on the ground.",
    });
  });
  answers(
    { appropriate: true, topics: ["Running"] },
    {
      title: "Inside a running stride",
      trail: "Running",
      intro: "Watch what happens between steps.",
      body: "A runner can have both feet off the ground at once.\n\nA walker usually keeps one foot on the ground. [1]\n\n".repeat(
        15,
      ),
      simple: "Look at which feet touch the ground.",
      deep: "There can be a gap between one foot lifting and the other landing.",
      tryIt: "Imagine pausing a video between steps.",
      question: "What might you see under both feet?",
      answer: "There can be a gap under both feet.",
    },
    approved,
  );
  const { data } = await request<{ lesson: ReaderData["lessons"][number] }>("/research", {
    ...inputs(),
    question: topicQuestion("Running", []),
  });
  expect(requests.map((r) => r.url)).toEqual(["https://en.wikipedia.org/api/rest_v1/page/summary/Running"]);
  expect(data.lesson.sources).toEqual([
    { label: "Wikipedia · Running", url: "https://en.wikipedia.org/w/index.php?oldid=1234" },
  ]);
  expect(run).toHaveBeenCalledTimes(3);
  for (const [, input] of run.mock.calls) {
    expect(input.response_format).toMatchObject({ type: "json_schema", json_schema: { type: "object" } });
  }
  expect(data.lesson.body).toContain("\n\n");
});

it("never retries or publishes an unreadable draft even in JSON mode", async () => {
  answers({ appropriate: true, topics: ["Shutter speed"] });
  run.mockResolvedValueOnce({ response: '{"title":"A shutter" "body":"missing comma"}' });
  const result = await request<{ error: string }>("/research", inputs());
  expect(result.data.error).toContain("couldn’t finish writing");
  expect(run).toHaveBeenCalledTimes(2);
  expect((await request()).data.lessons).toEqual([]);
});

it("rejects a redirected summary and resolves the title inside Wikipedia without requesting the redirect target", async () => {
  const contacted: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const req = new Request(url, init);
    contacted.push(new URL(req.url).hostname);
    if (url.includes("/page/summary/"))
      return new Response(null, { status: 302, headers: { location: "https://elsewhere.example.org/" } });
    return Response.json({
      query: { pages: [{ title: "Shutter speed", lastrevid: 555, extract: collection[0].body }] },
    });
  });
  answers({ appropriate: true, topics: ["Shutter speed"] }, article, approved);
  const result = await request<{ lesson: ReaderData["lessons"][number] }>("/research", inputs());
  expect(contacted).toEqual(["en.wikipedia.org", "en.wikipedia.org"]);
  expect(result.data.lesson.sources[0].url).toContain("oldid=555");
});
