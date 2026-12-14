// An edge login alone is insufficient. Verify the personal entry point with a
// locally signed Access assertion, including the SPA, API and share target.
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, expect, it, vi } from "vitest";
import { emptyShelf } from "../../src/shared/reading";
import { personalFetch } from "../../src/worker/personal";
import type { Env } from "../../src/worker/types";

afterEach(() => vi.unstubAllGlobals());

it("serves the owner, limits writes to this origin and rejects another valid identity", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const team = "private-test.cloudflareaccess.com";
  const root = "https://reader.test";
  const owner = "reader@example.com";
  const jwk = await exportJWK(publicKey);
  vi.stubGlobal("fetch", async (url: string) => {
    expect(String(url)).toBe("https://" + team + "/cdn-cgi/access/certs");
    return Response.json({ keys: [{ ...jwk, alg: "RS256", kid: "test-key" }] });
  });
  const assets = vi.fn(async () => new Response("Reader"));
  const config = {
    ...env,
    DB: env.DB,
    PRIMER_DEV_USER: undefined,
    PRIMER_AUTH_MODE: "cloudflare-access",
    CF_ACCESS_TEAM_DOMAIN: team,
    CF_ACCESS_AUD: "test-app",
    ALLOWED_EMAILS: owner,
    ASSETS: { fetch: assets },
  } as unknown as Env;
  const sign = (email: string) =>
    new SignJWT({ email })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setIssuer("https://" + team)
      .setAudience("test-app")
      .setSubject("test-user")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
  const token = await sign(owner);
  const other = await sign("someone@example.com");
  async function visit(path: string, assertion: string, body?: string | URLSearchParams) {
    const ctx = createExecutionContext();
    const request = new Request(root + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Cf-Access-Jwt-Assertion": assertion,
        Origin: root,
        ...(typeof body === "string" ? { "Content-Type": "application/json" } : {}),
      },
      body,
    });
    const res = await personalFetch(request, config, ctx);
    await waitOnExecutionContext(ctx);
    return res;
  }
  for (const path of ["/", "/api/reader", "/assets/app.js"]) {
    expect((await visit(path, other)).status).toBe(403);
  }
  expect(assets).not.toHaveBeenCalled();
  expect(await (await visit("/", token)).text()).toBe("Reader");
  const shelf = await visit("/api/reader", token);
  expect(shelf.headers.get("Cache-Control")).toContain("no-store");
  expect(await shelf.json()).toMatchObject({ state: emptyShelf, revision: 0 });
  expect((await visit("/api/reader/sources", token)).status).toBe(200);
  expect((await visit("/api/briefing/today", token)).status).toBe(404);
  expect((await visit("/api/briefing/generate", token, "{}")).status).toBe(404);
  const result = await visit("/api/reader/state", token, JSON.stringify({ state: emptyShelf, revision: 0 }));
  expect(result.status).toBe(200);
  const share = await visit("/share", token, new URLSearchParams({ text: "a & b" }));
  expect(share.status).toBe(303);
  expect(share.headers.get("Location")).toBe(root + "/sources#inbox=a%20%26%20b");
  expect(await (await visit("/api/reader", token)).json()).toMatchObject({ revision: 1, state: emptyShelf });
});
