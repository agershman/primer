// One protected hostname covers the API, HTML, images, scripts and share target.
// The Worker rechecks the signed identity even if a second route is added later.
import worker from "./index.js";
import { AuthError, createAuthProvider } from "./middleware/auth/index.js";
import type { Env } from "./types.js";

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
      !request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded") ||
      Number(request.headers.get("content-length") ?? 0) > 48000
    )
      return new Response("Share text or a link", { status: 400 });
    const fields = await request.formData();
    const contents = [
      ...new Set(
        ["title", "text", "url"].map((key) => fields.get(key)).filter((v) => typeof v === "string" && v.trim()),
      ),
    ]
      .join("\n")
      .slice(0, 4000);
    return Response.redirect(url.origin + "/world#inbox=" + encodeURIComponent(contents), 303);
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
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    // A personal reader should never trigger the work pipeline until a source is configured.
    if (
      event.cron === "0 5 * * *" &&
      !env.ANTHROPIC_API_KEY &&
      !env.OPENAI_API_KEY &&
      !env.GITHUB_TOKEN &&
      !env.SLACK_TOKEN &&
      !env.LINEAR_API_KEY &&
      !env.INCIDENT_IO_API_KEY
    ) {
      const feeds = await env.DB.prepare("SELECT 1 FROM source_instances LIMIT 1").first();
      if (!feeds) return;
    }
    return worker.scheduled(event, env, ctx);
  },
};
