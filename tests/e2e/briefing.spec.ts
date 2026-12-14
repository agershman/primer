import { expect, test } from "@playwright/test";
import { mockApi } from "./api-mocks";

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "America/New_York" });

// A fast run can finish between two status polls. The response itself must clear the spinner.
test("a rejected run reports the budget limit and restores the generate button", async ({ page }) => {
  const recorder = await mockApi(page, {
    "/api/me": {
      email: "reader@example.com",
      aboutStatement: "I work on databases.",
      focusStatement: "Postgres query planning.",
      isAdmin: false,
      needsBootstrapWelcome: false,
      settings: { signalSurfaceMap: {} },
      identity: { email: "reader@example.com" },
    },
    "/api/briefing/status": { status: "idle" },
    "/api/briefing/generate": { status: "failed", reason: "monthly_budget_exceeded" },
    "/api/briefings*": { briefings: [], hasMore: false, total: 0 },
    "/api/briefings/dates": { dates: [] },
  });
  await page.goto("/work");
  const generate = page.getByRole("button", { name: /Generate now/i }).first();
  await generate.click();
  await expect(page.getByText(/Monthly AI budget reached/).first()).toBeVisible();
  await expect(generate).toBeEnabled();
  expect(recorder.byPath("/api/briefing/generate")).toHaveLength(1);
});

// The demo used to look complete while the real feed never rendered a quiz.
test("the feed renders an inline question and shows a clearly labeled sample grade", async ({ page }) => {
  // At 8pm Eastern the UTC day has already changed. Local dates must stay put.
  await page.clock.setFixedTime(new Date("2026-03-02T01:00:00Z"));
  await page.addInitScript(() => localStorage.setItem("primer:demo-mode", "1"));
  await page.goto("/work");
  await expect(page.getByRole("heading", { name: "Sunday, March 1", exact: true })).toBeVisible();
  await page.getByPlaceholder(/Type your answer/).first().fill("I would check how many connections are in use.");
  await page.getByRole("button", { name: "Submit", exact: true }).first().click();
  await expect(page.getByText(/Sample assessment/).first()).toBeVisible();
  // Long inline formulas must wrap. Fenced code still scrolls inside its own block.
  await page.getByText(/pool_size ≥/).first().scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
