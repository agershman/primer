import { Hono } from "hono";
import { stream } from "hono/streaming";
import { z } from "zod";
import { fileLimit, isSourceLink } from "../../shared/reader-sources.js";
import { parseBody } from "../../shared/schemas.js";
import { services } from "../../shared/source-catalog.js";
import { readerMonthlyMaximum, readerUsage, reserveReaderCall, setReaderPause } from "../db/reader-budget.js";
import { addAccount, changeAccount, claimImport, removeWatch, watch } from "../db/reader-sources.js";
import { readShelf, saveReadingLimit, setConnection } from "../db/reading.js";
import { createSourceInstance, deleteSourceInstance, updateSourceInstance } from "../db/source-instance-queries.js";
import { accountExcerpts } from "../integrations/reader-accounts.js";
import { requireAdmin } from "../middleware/require-admin.js";
import { listSources, previewSource } from "../services/reader-sources.js";
import { researchReady } from "../services/reading.js";
import { prepareImport } from "../services/sources/import.js";
import { inspectLink } from "../services/sources/public-link.js";
import { seal } from "../services/sources/vault.js";
import type { Env, UserContext } from "../types.js";

type AppEnv = { Bindings: Env; Variables: { user: UserContext } };
export const readerSourcesRoutes = new Hono<AppEnv>();

const publication = z
  .object({ url: z.string().trim().refine(isSourceLink), label: z.string().trim().max(100).optional() })
  .strict();
const usageLimit = z.union([
  z.object({ limit: z.number().nonnegative().max(readerMonthlyMaximum).multipleOf(0.01) }).strict(),
  z.object({ paused: z.boolean() }).strict(),
]);
const toggle = z.object({ enabled: z.boolean() }).strict();

readerSourcesRoutes.get("/reader/usage", async (c) => {
  const user = c.get("user");
  return c.json(await readerUsage(c.env.DB, user.userId, user.isAdmin));
});
readerSourcesRoutes.patch("/reader/usage", requireAdmin, async (c) => {
  const input = await parseBody(c.req.raw, usageLimit);
  if (!input.ok) return c.json(input.error, 400);
  const user = c.get("user");
  if ("paused" in input.data) await setReaderPause(c.env.DB, user.userId, input.data.paused);
  else await saveReadingLimit(c.env.DB, user.userId, input.data.limit);
  return c.json(await readerUsage(c.env.DB, user.userId, user.isAdmin));
});
readerSourcesRoutes.patch("/reader/connections/:id", requireAdmin, async (c) => {
  const input = await parseBody(c.req.raw, toggle);
  if (!input.ok) return c.json(input.error, 400);
  const id = c.req.param("id");
  const user = c.get("user");
  const list = await listSources(c.env, user);
  if (!list.sources.some((source) => source.kind === "connection" && source.id === id))
    return c.json({ error: "Unknown connection." }, 404);
  await setConnection(c.env.DB, user.userId, id, input.data.enabled);
  return c.json({ ok: true });
});
readerSourcesRoutes.get("/reader/sources", async (c) => c.json(await listSources(c.env, c.get("user"))));

readerSourcesRoutes.post("/reader/sources", requireAdmin, async (c) => {
  const input = await parseBody(c.req.raw, publication);
  if (!input.ok) return c.json({ error: "Enter an HTTPS feed address." }, 400);
  const address = new URL(input.data.url);
  address.hash = "";
  try {
    const { id } = await createSourceInstance(c.env.DB, {
      kind: "rss",
      label: input.data.label || address.hostname,
      url: address.href,
    });
    return c.json({ id }, 201);
  } catch (error) {
    if (/UNIQUE/i.test(String(error))) return c.json({ error: "Already following this publication." }, 409);
    throw error;
  }
});
readerSourcesRoutes.patch("/reader/sources/:id", requireAdmin, async (c) => {
  const input = await parseBody(c.req.raw, toggle);
  if (!input.ok) return c.json(input.error, 400);
  if (!input.data.enabled) await removeWatch(c.env.DB, c.get("user").userId, c.req.param("id")).run();
  const updated = await updateSourceInstance(c.env.DB, c.req.param("id"), input.data);
  return updated ? c.json({ ok: true }) : c.json({ error: "Unknown publication." }, 404);
});
readerSourcesRoutes.delete("/reader/sources/:id", requireAdmin, async (c) => {
  await removeWatch(c.env.DB, c.get("user").userId, c.req.param("id")).run();
  const deleted = await deleteSourceInstance(c.env.DB, c.req.param("id"));
  return c.json({ deleted });
});

readerSourcesRoutes.post("/reader/sources/:id/preview", requireAdmin, async (c) => {
  try {
    const shelf = await readShelf(c.env.DB, c.get("user").userId);
    if (shelf.state.audience === "young") return c.json({ error: "This profile uses the edited collection." }, 403);
    const excerpts = await previewSource(c.env, c.get("user"), c.req.param("id"));
    if (!excerpts) return c.json({ error: "Source unavailable." }, 404);
    return c.json({ excerpts });
  } catch {
    return c.json({ error: "Couldn’t read the source." }, 502);
  }
});

const accountSchema = z
  .object({
    service: z.string(),
    token: z
      .string()
      .trim()
      .regex(/^[\x21-\x7e]{6,4096}$/),
    label: z.string().trim().max(100),
    scope: z.string().trim().max(500),
  })
  .strict();

readerSourcesRoutes.post("/reader/accounts", requireAdmin, async (c) => {
  const user = c.get("user");
  if (!c.env.READER_VAULT_KEY) return c.json({ error: "Account storage unavailable." }, 503);
  if ((await readShelf(c.env.DB, user.userId)).state.audience === "young")
    return c.json({ error: "Unavailable for this profile." }, 403);
  const parsed = await parseBody(c.req.raw, accountSchema);
  if (!parsed.ok) return c.json({ error: "Check your account details." }, 400);
  const service = services.find((s) => s.id === parsed.data.service);
  if (!service) return c.json({ error: "Choose a supported service." }, 400);
  const { token, scope, label } = parsed.data;
  const input = { token, scope, service: service.id };
  try {
    await accountExcerpts(input);
  } catch {
    return c.json({ error: "Check the access key, selection and read permissions." }, 422);
  }
  const id = "acc-" + crypto.randomUUID();
  const secret = await seal(c.env, "account:" + user.userId + ":" + id, input);
  await addAccount(c.env.DB, user.userId, id, service.id, label || service.name, secret);
  return c.json({ id }, 201);
});
readerSourcesRoutes.patch("/reader/accounts/:id", requireAdmin, async (c) => {
  const input = await parseBody(c.req.raw, toggle);
  if (!input.ok) return c.json(input.error, 400);
  const changed = await changeAccount(c.env.DB, c.get("user").userId, c.req.param("id"), input.data.enabled);
  return changed ? c.json({ ok: true }) : c.json({ error: "Unknown account." }, 404);
});
readerSourcesRoutes.delete("/reader/accounts/:id", requireAdmin, async (c) => {
  const deleted = await changeAccount(c.env.DB, c.get("user").userId, c.req.param("id"));
  return c.json({ deleted });
});
readerSourcesRoutes.patch("/reader/daily/:id", requireAdmin, async (c) => {
  const input = await parseBody(c.req.raw, toggle);
  if (!input.ok) return c.json(input.error, 400);
  const user = c.get("user"),
    id = c.req.param("id");
  if (!input.data.enabled) {
    await removeWatch(c.env.DB, user.userId, id).run();
    return c.json({ ok: true });
  }
  if (!c.env.READER_VAULT_KEY || (await readShelf(c.env.DB, user.userId)).state.audience === "young")
    return c.json({ error: "Daily reading unavailable." }, 403);
  const list = await listSources(c.env, user);
  const source = list.sources.find((s) => s.id === id && s.enabled && s.kind !== "connection");
  if (!source) return c.json({ error: "Source unavailable." }, 404);
  if (!source.daily && !(await watch(c.env.DB, user.userId, id)))
    return c.json({ error: "Eight daily sources are already selected." }, 409);
  return c.json({ ok: true });
});
readerSourcesRoutes.post("/reader/inspect", requireAdmin, async (c) => {
  const input = await parseBody(c.req.raw, z.object({ url: z.string().trim().refine(isSourceLink) }).strict());
  if (!input.ok) return c.json({ error: "Check the public link." }, 400);
  if ((await readShelf(c.env.DB, c.get("user").userId)).state.audience === "young")
    return c.json({ error: "Unavailable for this profile." }, 403);
  try {
    return c.json(await inspectLink(input.data.url));
  } catch {
    return c.json({ error: "Can’t read that page. Paste a selection or upload a copy." }, 422);
  }
});

readerSourcesRoutes.post("/reader/import", requireAdmin, async (c) => {
  const user = c.get("user");
  if (!researchReady(c.env) || (await readShelf(c.env.DB, user.userId)).state.audience === "young")
    return c.json({ error: "Import unavailable." }, 403);
  if (Number(c.req.header("content-length") || 0) > fileLimit + 16384) return c.json({ error: "File too large." }, 413);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string" || file.size === 0 || file.size > fileLimit)
    return c.json({ error: "Choose a file up to 8 MB." }, 400);
  const job = prepareImport(file);
  if (!job) return c.json({ error: "Unsupported file." }, 400);
  const budget = await readerUsage(c.env.DB, user.userId, false);
  if (budget.paused || budget.estimated >= budget.limit || !(await claimImport(c.env.DB, user.userId)))
    return c.json({ error: "Import limit reached or cloud AI paused." }, 429);
  const hold = await reserveReaderCall(c.env, user.userId, job.charge);
  if (!hold) return c.json({ error: "Cloud AI is paused or the file would exceed the monthly limit." }, 429);
  // Stream keepalives while large files convert. A disconnected browser loses the
  // draft by design. Never store private uploads or drafts in notification rows.
  const conversion = job
    .convert(c.env, hold)
    .then((result) => {
      const text = result.trim();
      return { text: text.slice(0, 80000), truncated: text.length > 80000 };
    })
    .catch(() => ({ error: "Conversion failed." }));
  c.executionCtx.waitUntil(conversion);
  c.header("Content-Type", "application/json");
  return stream(c, async (out) => {
    await out.write(" ");
    const timer = setInterval(() => void out.write(" "), 15000);
    try {
      await out.write(JSON.stringify(await conversion));
    } finally {
      clearInterval(timer);
    }
  });
});
