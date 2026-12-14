import { Hono } from "hono";
import { z } from "zod";
import { isSourceLink, type ReaderUsage } from "../../shared/reader-sources.js";
import { parseBody } from "../../shared/schemas.js";
import { getMonthlySpend } from "../db/queries.js";
import { readShelf, saveReadingLimit, setConnection } from "../db/reading.js";
import { createSourceInstance, deleteSourceInstance, updateSourceInstance } from "../db/source-instance-queries.js";
import { requireAdmin } from "../middleware/require-admin.js";
import { listSources, previewSource } from "../services/reader-sources.js";
import type { Env, UserContext } from "../types.js";

type AppEnv = { Bindings: Env; Variables: { user: UserContext } };
export const readerSourcesRoutes = new Hono<AppEnv>();

const publication = z
  .object({ url: z.string().trim().refine(isSourceLink), label: z.string().trim().max(100).optional() })
  .strict();
const usageLimit = z.object({ limit: z.number().nonnegative() }).strict();
const toggle = z.object({ enabled: z.boolean() }).strict();

readerSourcesRoutes.get("/reader/usage", async (c) => {
  const user = c.get("user");
  return c.json({
    estimated: await getMonthlySpend(c.env.DB, user.userId),
    limit: user.settings.budgetCapMonthly ?? 20,
    canManage: user.isAdmin,
  } satisfies ReaderUsage);
});
readerSourcesRoutes.patch("/reader/usage", requireAdmin, async (c) => {
  const input = await parseBody(c.req.raw, usageLimit);
  if (!input.ok) return c.json(input.error, 400);
  await saveReadingLimit(c.env.DB, c.get("user").userId, input.data.limit);
  return c.json({ ok: true });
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
  const updated = await updateSourceInstance(c.env.DB, c.req.param("id"), input.data);
  return updated ? c.json({ ok: true }) : c.json({ error: "Unknown publication." }, 404);
});
readerSourcesRoutes.delete("/reader/sources/:id", requireAdmin, async (c) => {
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
