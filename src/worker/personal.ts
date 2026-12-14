export { ReadingWorkflow } from "./reading-workflow.js";

// One protected hostname covers the API, HTML, images, scripts and share target.
// The Worker rechecks the signed identity even if a second route is added later.
import { Hono } from "hono";
import { reapStuckNotifications } from "./db/notifications-queries.js";
import { AuthError, createAuthProvider } from "./middleware/auth/index.js";
import { userContext } from "./middleware/user-context.js";
import { readerSourcesRoutes } from "./routes/reader-sources.js";
import { readingRoutes } from "./routes/reading.js";
import { systemHealthRoutes } from "./routes/system/health.js";
import { morningLesson } from "./services/morning.js";
import { refreshDaily } from "./services/sources/daily.js";
import type { Env } from "./types.js";

// Mount only reader endpoints. The compatibility API and briefing pipeline
// stay outside the personal Worker, even if new routes are added to index.ts.
const worker = new Hono();
worker.use("/api/*", userContext);
worker.route("/api", systemHealthRoutes);
worker.route("/api", readingRoutes);
worker.route("/api", readerSourcesRoutes);

export async function personalFetch(request: Request, env: Env, ctx: ExecutionContext) {
  const url = new URL(request.url);
  if (
    env.PRIMER_AUTH_MODE !== "cloudflare-access" ||
    !/^\S+@[^@,\s]+$/.test(env.ALLOWED_EMAILS?.trim() ?? "") ||
    env.ALLOWED_EMAILS?.includes(",") ||
    !env.CF_ACCESS_TEAM_DOMAIN ||
    !env.CF_ACCESS_AUD ||
    env.ALLOWED_EMAIL_DOMAINS?.trim() ||
    env.PRIMER_DEV_USER ||
    !env.ASSETS
  )
    return new Response("Private deployment not configured", { status: 503 });
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      if (request.headers.get("Origin") !== url.origin || request.headers.get("Sec-Fetch-Site") === "cross-site")
        return new Response("Same origin required", { status: 403 });
    }
    const result = await worker.fetch(request, env, ctx);
    const headers = new Headers(result.headers);
    headers.delete("Access-Control-Allow-Origin");
    headers.set("Cache-Control", "private, no-store");
    return new Response(result.body, { status: result.status, headers });
  }
  try {
    await createAuthProvider(env).authenticate(request);
  } catch (e) {
    return new Response("Access required", { status: e instanceof AuthError ? e.status : 403 });
  }
  if (url.pathname === "/share" && request.method === "POST") {
    if (
      !/^(application\/x-www-form-urlencoded|multipart\/form-data)/.test(request.headers.get("content-type") ?? "") ||
      Number(request.headers.get("content-length") ?? 0) > 8500000
    )
      return new Response("Share text or a link", { status: 400 });
    const fields = await request.formData();
    if (fields.get("attachment") instanceof File)
      return Response.redirect(url.origin + "/sources#shareError=failed", 303);
    const contents = [
      ...new Set(
        ["title", "text", "url"].map((key) => fields.get(key)).filter((v) => typeof v === "string" && v.trim()),
      ),
    ]
      .join("\n")
      .slice(0, 4000);
    return Response.redirect(url.origin + "/sources#inbox=" + encodeURIComponent(contents), 303);
  }
  const resp = await env.ASSETS.fetch(request);
  const headers = new Headers(resp.headers);
  headers.set("Cache-Control", url.pathname.startsWith("/assets/") ? "private, max-age=3600" : "private, no-store");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
  return new Response(resp.body, { status: resp.status, headers });
}
export default {
  fetch: personalFetch,
  async scheduled(event: ScheduledEvent, env: Env) {
    if (event.cron === "0 10 * * *") {
      await refreshDaily(env);
      return morningLesson(env);
    }
    if (event.cron !== "0 3 * * SUN") return;
    const users = await env.DB.prepare("SELECT id FROM users").all<{ id: string }>();
    for (const { id } of users.results) await reapStuckNotifications(env.DB, id);
  },
};
