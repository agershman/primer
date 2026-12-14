import { collection } from "../../src/shared/collection";
import { morningLesson } from "../../src/worker/services/morning";
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emptyShelf, type ReaderData } from "../../src/shared/reading";
import worker from "../../src/worker/index";
import type { Env } from "../../src/worker/types";

import { refreshDaily } from "../../src/worker/services/sources/daily";
import { accountExcerpts } from "../../src/worker/integrations/reader-accounts";
const outbound = vi.fn();
const toMarkdown = vi.fn();
const db = env.DB;
const run = vi.fn();
const owner = "owner@example.com";
const bindings = {
  ...env,
  DB: db,
  AI: { run, toMarkdown },
  READER_VAULT_KEY: btoa("s".repeat(32)),
  ENABLE_READER_AI: "true",
  PRIMER_AUTH_MODE: "dev-header",
  PRIMER_DEV_USER: owner,
} as unknown as Env;
async function request<T = ReaderData>(path = "", body?: unknown, email = owner, method = body ? "POST" : "GET") {
  const ctx = createExecutionContext();
  const req = new Request("https://primer.test/api/reader" + path, {
    method,
    headers: {
      "X-Primer-Dev-User": email,
      ...(body instanceof FormData ? {} : { "content-type": "application/json" }),
    },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const response = await worker.fetch(req, bindings, ctx);
  const data = await response.json<T>();
  await waitOnExecutionContext(ctx);
  return { status: response.status, data };
}

beforeEach(async () => {
  await db.prepare("DELETE FROM users").run();
  await db.prepare("DELETE FROM source_instances").run();
  run.mockReset();
  toMarkdown.mockReset();
  vi.stubGlobal("fetch", outbound.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
});
const url = "https://example.org/stories/garden";
const feed = "https://example.org/feed.xml";
const page = "The seedlings have started to sprout. A climbing stem will wind around the support as it grows.";
const xml =
  "<rss><channel><title>The Garden</title><item><title>Peas</title><link>" +
  url +
  "</link><description>Green</description></item></channel></rss>";
const token = "sample-test-credential";
const account = { service: "github", scope: "https://github.com/studio/atlas", label: "My atlas", token };
const cron = () => refreshDaily({ ...bindings, ALLOWED_EMAILS: owner });
it("reads an article and resolves an advertised feed without following or saving anything", async () => {
  outbound.mockResolvedValueOnce(
    new Response(
      '<html><head><title>Peas &amp; beans</title><link rel="alternate" type="application/rss+xml" href="../feed.xml"></head><body><article><p>' +
        page +
        "</p></article></body></html>",
    ),
  );
  expect((await request("/inspect", { url })).data).toEqual({
    kind: "article",
    url,
    title: "Peas & beans",
    text: page,
    feed,
  });
  expect(outbound).toHaveBeenCalledTimes(1);
  expect((await request("/sources")).data).toMatchObject({ sources: [] });
  expect((await request()).data.state.notes).toEqual([]);
  expect(run).not.toHaveBeenCalled();
});
it("identifies direct feeds and labels media descriptions", async () => {
  outbound.mockResolvedValueOnce(new Response(xml));
  expect((await request("/inspect", { url: feed })).data).toMatchObject({ kind: "feed", feed, title: "The Garden" });
  outbound.mockResolvedValueOnce(
    new Response(
      '<meta property="og:type" content="video.other"><meta property="og:description" content="Teaser"><p>' +
        page +
        "</p>",
    ),
  );
  expect((await request("/inspect", { url })).data).toMatchObject({ kind: "media", text: "Teaser" });
});
it("stops before a nonpublic redirect and omits session headers", async () => {
  outbound.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://localhost/notes" } }));
  expect((await request("/inspect", { url })).status).toBe(422);
  expect(outbound).toHaveBeenCalledTimes(1);
  expect(Object.keys(outbound.mock.calls[0][1].headers)).toEqual(["Accept"]);
});
it("only checks selected sources and clears the encrypted selection on pause", async () => {
  const {
    data: { id },
  } = await request<{ id: string }>("/sources", { url: feed, label: "The Garden" });
  await cron();
  expect(outbound).not.toHaveBeenCalled();
  expect((await request("/daily/" + id, { enabled: true }, owner, "PATCH")).status).toBe(200);
  outbound.mockResolvedValueOnce(new Response(xml));
  await cron();
  await cron();
  expect(outbound).toHaveBeenCalledTimes(1);
  expect((await request("/daily")).data).toMatchObject([{ id, publication: "The Garden", title: "Peas" }]);
  const row = await db.prepare("SELECT snapshot FROM reader_watches").first<{ snapshot: string }>();
  expect(row?.snapshot).toBeTruthy();
  expect(row?.snapshot).not.toContain("Peas");
  expect((await request()).data.discoveries).toHaveLength(1);
  expect((await request("/daily", undefined, "other@example.com")).data).toEqual([]);
  await request("/sources/" + id, { enabled: false }, owner, "PATCH");
  expect((await request("/daily")).data).toEqual([]);
  expect(await db.prepare("SELECT * FROM reader_watches").first()).toBeNull();
  expect(run).not.toHaveBeenCalled();
});
it("protects account credentials and drops both key and daily data on disconnect", async () => {
  outbound.mockImplementation(async () => Response.json([{ title: "Drawing maps", body: page, html_url: url }]));
  const {
    data: { id },
    status,
  } = await request<{ id: string }>("/accounts", account);
  expect(status).toBe(201);
  expect(outbound).toHaveBeenCalledWith(
    expect.stringMatching(/^https:\/\/api.github.com\/repos\/studio\/atlas\/issues/),
    expect.objectContaining({
      redirect: "manual",
      headers: expect.objectContaining({ Authorization: "Bearer " + token }),
    }),
  );
  const raw = JSON.stringify(await db.prepare("SELECT * FROM reader_accounts").first());
  expect(raw).not.toContain(token);
  expect(raw).not.toContain(account.scope);
  expect((await request("/sources")).data).toMatchObject({ sources: [{ kind: "account", label: account.label, id }] });
  const preview = "/sources/" + id + "/preview";
  expect((await request(preview, {}, "other@example.com")).status).toBe(403);
  expect((await request(preview, {})).data).toMatchObject({ excerpts: [{ title: "Drawing maps", url }] });
  await request("/daily/" + id, { enabled: true }, owner, "PATCH");
  await cron();
  expect((await request()).data.discoveries).toMatchObject([{ title: "Drawing maps" }]);
  await request("/accounts/" + id, undefined, owner, "DELETE");
  expect((await request(preview, {})).status).toBe(404);
  expect(await db.prepare("SELECT * FROM reader_accounts").first()).toBeNull();
  expect(await db.prepare("SELECT * FROM reader_watches").first()).toBeNull();
  expect(run).not.toHaveBeenCalled();
});
it("rejects an unsuccessful sample read without exposing or storing a key", async () => {
  outbound.mockResolvedValueOnce(new Response(token, { status: 401 }));
  const result = await request("/accounts", account);
  expect(result.status).toBe(422);
  expect(JSON.stringify(result.data)).not.toContain(token);
  expect(await db.prepare("SELECT * FROM reader_accounts").first()).toBeNull();
});
it("normalizes each provider's sample", async () => {
  const cases = [
    ["notion", "a".repeat(32), { results: [{ type: "paragraph", paragraph: { rich_text: [{ plain_text: page }] } }] }],
    ["raindrop", "", { items: [{ title: page, link: url }] }],
    ["readwise", "", { results: [{ title: page, source_url: url }] }],
    ["incident_io", "", { incidents: [{ name: page }] }],
    ["linear", "", { data: { viewer: { assignedIssues: { nodes: [{ title: page }] } } } }],
    ["slack", "https://team.slack.com/archives/C12345678", { ok: true, messages: [{ text: page }] }],
  ] as const;
  for (const [service, scope, response] of cases) {
    outbound.mockResolvedValueOnce(Response.json(response));
    const [entry] = await accountExcerpts({ service, scope, token });
    expect(entry.text).toContain(page);
    expect(outbound.mock.lastCall?.[1].redirect).toBe("manual");
  }
});
function upload(name: string, type: string) {
  const form = new FormData();
  form.set("file", new File(["sample"], name, { type }));
  return request<{ text: string }>("/import", form);
}
it("converts documents, pictures and recordings to drafts and accounts for inference", async () => {
  toMarkdown.mockResolvedValue({ format: "markdown", data: page });
  expect((await upload("lesson.docx", "application/octet-stream")).data.text).toEqual(page);
  run.mockResolvedValueOnce({ choices: [{ message: { content: page } }] });
  expect((await upload("scan.png", "image/png")).data.text).toEqual(page);
  run.mockResolvedValueOnce({ text: page, transcription_info: { duration: 20 } });
  expect((await upload("music.mp3", "audio/mpeg")).data.text).toEqual(page);
  expect((await request()).data.state.notes).toEqual([]);
  expect((await request<{ estimated: number }>("/usage")).data.estimated).toBeGreaterThan(0);
  expect(outbound).not.toHaveBeenCalled();
});
it("limits file conversion attempts and rejects empty uploads", async () => {
  expect((await request("/import", new FormData())).status).toBe(400);
  toMarkdown.mockResolvedValue({ format: "markdown", data: page });
  for (let i = 0; i < 10; i++) expect((await upload("paper.pdf", "application/pdf")).status).toBe(200);
  expect((await upload("paper.pdf", "application/pdf")).status).toBe(429);
  expect(toMarkdown).toHaveBeenCalledTimes(10);
});
it("keeps source controls owner-only regardless of reading audience", async () => {
  const other = "other@example.com";
  await request();
  await request("/state", { revision: 0, state: { ...emptyShelf, audience: "young" } }, other);
  expect((await request("/inspect", { url }, other)).status).toBe(403);
  expect((await request("/accounts", account, other)).status).toBe(403);
  expect((await request("/import", new FormData(), other)).status).toBe(403);
  expect(outbound).not.toHaveBeenCalled();
  expect(run).not.toHaveBeenCalled();
  await request("/state", { revision: 0, state: { ...emptyShelf, audience: "young" } });
  toMarkdown.mockResolvedValue({ format: "markdown", data: page });
  expect((await upload("paper.pdf", "application/pdf")).data.text).toBe(page);
  expect(toMarkdown).toHaveBeenCalledTimes(1);
});

it("bounds daily opt-ins per owner while allowing repeat requests", async () => {
  const ids: string[] = [];
  for (let i = 0; i < 9; i++) {
    const result = await request<{ id: string }>("/sources", { url: feed + "?issue=" + i });
    ids.push(result.data.id);
  }
  const enroll = (id: string) => request("/daily/" + id, { enabled: true }, owner, "PATCH");
  for (const id of ids.slice(0, 8)) expect((await enroll(id)).status).toBe(200);
  expect((await enroll(ids[0])).status).toBe(200);
  expect((await enroll(ids[8])).status).toBe(409);
  expect(outbound).not.toHaveBeenCalled();
});

it("a late response cannot restore a subscription after opt-out and re-enrollment", async () => {
  const {
    data: { id },
  } = await request<{ id: string }>("/sources", { url: feed });
  const set = (enabled: boolean) => request("/daily/" + id, { enabled }, owner, "PATCH");
  await set(true);
  outbound.mockImplementationOnce(async () => {
    await set(false);
    await set(true);
    return new Response(xml);
  });
  await cron();
  expect(outbound).toHaveBeenCalledTimes(1);
  expect((await request("/daily")).data).toEqual([]);
  expect(await db.prepare("SELECT snapshot, checked_at FROM reader_watches").first()).toEqual({
    snapshot: null,
    checked_at: null,
  });
});

it("checking a watch alone never sends data to AI, explicit morning consent uses just the fresh excerpt", async () => {
  const {
    data: { id },
  } = await request<{ id: string }>("/sources", { url: feed, label: "The garden" });
  await request("/daily/" + id, { enabled: true }, owner, "PATCH");
  outbound.mockResolvedValueOnce(new Response(xml.replace("Green", page)));
  await cron();
  const morning = () => morningLesson({ ...bindings, ALLOWED_EMAILS: owner });
  await morning();
  expect(run).not.toHaveBeenCalled();
  await request("/state", { revision: 0, state: { ...emptyShelf, morning: "daily", interests: ["climbing"] } });
  for (const response of [collection[0], { supported: true, relevant: true, safe: true, sources: [1] }]) {
    run.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify(response) } }],
      usage: { prompt_tokens: 230, completion_tokens: 132 },
    });
  }
  await morning();
  expect(outbound).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(run.mock.calls)).not.toContain(url);
  expect(JSON.stringify(run.mock.calls)).toContain(page);
  const [lesson] = (await request()).data.lessons;
  expect(lesson.passage).toContain(page);
  expect(lesson.sources).toEqual([{ url, label: "Peas" }]);
});

it("a one-off daily run refreshes only watched sources, without switching on automatic generation", async () => {
  const {
    data: { id },
  } = await request<{ id: string }>("/sources", { url: feed, label: "Garden journal" });
  await request("/sources", { url: feed + "?off=1", label: "Other journal" });
  await request("/daily/" + id, { enabled: true }, owner, "PATCH");
  const body = { id: crypto.randomUUID(), mode: "daily" };
  await request("/usage", { paused: true }, owner, "PATCH");
  await request("/morning", body);
  expect(outbound).not.toHaveBeenCalled();
  await request("/usage", { paused: false }, owner, "PATCH");
  outbound.mockResolvedValueOnce(new Response(xml.replace("Green", page)));
  for (const response of [collection[0], { supported: true, relevant: true, safe: true, sources: [1] }]) {
    run.mockResolvedValueOnce({ response, usage: { prompt_tokens: 230, completion_tokens: 132 } });
  }
  const result = await request<{ lesson: ReaderData["lessons"][number] }>("/morning", body);
  expect(result.data.lesson.passage).toContain(page);
  expect(outbound).toHaveBeenCalledTimes(1);
  expect(outbound.mock.calls[0][0]).toBe(feed);
  expect((await request()).data.state.morning).toBeUndefined();
  expect(run).toHaveBeenCalledTimes(2);
});

it("validates Worker requests for feed discovery, preview and credentialed reads", async () => {
  const homepage = "https://example.org/";
  const seen: Request[] = [];
  outbound.mockImplementation(async (target: string, init: RequestInit) => {
    const req = new Request(target, init);
    seen.push(req);
    if (target === homepage) return new Response("<html><title>The garden</title><p>" + page + "</p></html>");
    if (target === homepage + "feed") return new Response(xml);
    return Response.json([{ title: "Winter gardens", body: page }]);
  });
  const inspected = await request<{ feed: string }>("/inspect", { url: homepage });
  expect(inspected.data.feed).toBe(homepage + "feed");
  const {
    data: { id },
  } = await request<{ id: string }>("/sources", { url: inspected.data.feed, label: "Sample" });
  expect((await request("/sources/" + id + "/preview", {})).data).toMatchObject({ excerpts: [{ title: "Peas" }] });
  expect((await request("/accounts", account)).status).toBe(201);
  expect(seen.map((req) => req.redirect)).toEqual(["manual", "manual", "manual", "manual"]);
  expect(seen.slice(0, 3).every((req) => !req.headers.has("authorization"))).toBe(true);
  expect(seen[3].headers.get("authorization")).toBe("Bearer " + token);
});
it("does not follow a service redirect or pass its credentials to the next host", async () => {
  outbound.mockImplementation(async (target: string, init: RequestInit) => {
    const req = new Request(target, init);
    expect(req.redirect).toBe("manual");
    return new Response("Moved", { status: 307, headers: { location: "https://elsewhere.example.org/new" } });
  });
  expect((await request("/accounts", account)).status).toBe(422);
  expect(outbound).toHaveBeenCalledTimes(1);
  expect(await db.prepare("SELECT * FROM reader_accounts").first()).toBeNull();
});
