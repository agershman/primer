import type { Page } from "@playwright/test";
import { emptyShelf } from "../../src/shared/reading";

type Call = { method: string; path: string; body: unknown };
type Replies = Record<string, unknown>;

// Record every API call, including requests without a fixture. Unexpected routes
// fail closed instead of silently exercising an external service.
export async function mockApi(page: Page, overrides: Replies = {}) {
  const usage = {
    estimated: 0.012,
    limit: 5,
    maximum: 20,
    held: 0,
    paused: false,
    research: 2,
    researchLimit: 10,
    narrations: 1,
    narrationLimit: 10,
    canManage: true,
  };
  const replies: Replies = {
    "/api/reader": {
      state: emptyShelf,
      revision: 0,
      lessons: [],
      canResearch: true,
      canManageSources: true,
      canConnect: true,
    },
    "/api/reader/daily": { following: [], discoveries: [], morningLesson: null },
    "/api/reader/state": { revision: 1 },
    "/api/reader/usage": (body: object, method: string) => (method === "PATCH" ? Object.assign(usage, body) : usage),
    "/api/reader/sources": { sources: [], canManage: true },
    ...overrides,
  };
  const calls: Call[] = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const body = req.postData() ? req.postDataJSON() : null;
    const method = req.method();
    calls.push({ method, path, body });
    const reply = replies[path];
    if (reply === undefined) return route.fulfill({ status: 404, json: { error: "Missing mock" } });
    await route.fulfill({ json: typeof reply === "function" ? reply(body, method) : reply });
  });
  return { calls, byPath: (path: string) => calls.filter((call) => call.path === path) };
}
