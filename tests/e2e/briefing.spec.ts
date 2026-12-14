import { expect, test } from "@playwright/test";
import { mockApi } from "./api-mocks";

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "America/New_York" });

test("old briefing links, unknown pages and remembered demo flags never leave the reader", async ({ page }) => {
  const api = await mockApi(page);
  await page.addInitScript(() => localStorage.setItem("primer:demo-mode", "1"));
  for (const [link, destination] of Object.entries({
    "/work": "/sources",
    "/admin/sources": "/sources",
    "/briefing/2025-11-12": "/saved",
    "/archive": "/saved",
    "/help/users/setup": "/world",
    "/analytics": "/world",
    "/bookmarks": "/saved",
    "/concepts/abc": "/trails",
    "/calibrate": "/review",
    "/old-path": "/old-path",
    "/": "/",
  })) {
    await page.goto(link);
    await expect(page.getByRole("navigation", { name: "Reader" })).toBeVisible();
    await expect.poll(() => new URL(page.url()).pathname).toBe(destination);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(
      /Cinder|Work sources|Work briefing|Open Work|Slack|Linear|GitHub|Hacker News|incident\.io/i,
    );
  }
  expect(api.calls.every((call) => call.path.startsWith("/api/reader"))).toBe(true);
});
test("research restores the action after a budget rejection", async ({ page }) => {
  const api = await mockApi(page, { "/api/reader/research": { error: "Research is paused at the monthly limit." } });
  await page.goto("/ask");
  await page.getByLabel("Your question").fill("How do monarch butterflies migrate?");
  await page.getByText("Explore this question").click();
  await page.getByRole("button", { name: "Research this question" }).click();
  await expect(page.getByRole("alert")).toContainText("monthly limit");
  await expect(page.getByRole("button", { name: "Research this question" })).toBeEnabled();
  expect(api.byPath("/api/reader/research")).toHaveLength(1);
});
test("missing passages cannot silently become public questions", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/ask?note=missing");
  await expect(page.getByText("Passage unavailable")).toBeVisible();
  await expect(page.getByLabel("Your question")).toHaveCount(0);
  await page.getByText("Back to your notes").click();
  await expect(page.getByLabel("Add a note")).toBeVisible();
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
});
