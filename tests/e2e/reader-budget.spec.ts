// Pausing must take effect across the reader and must survive a limit edit.
import { expect, test } from "@playwright/test";
import { emptyShelf } from "../../src/shared/reading";
import { mockApi } from "./api-mocks";

test("pause cloud AI from a phone, edit the budget, and explicitly resume", async ({ page }) => {
  const calls = await mockApi(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/world#ai-usage");
  const pause = page.getByRole("button", { name: "Pause cloud AI" });
  await expect(pause).toBeInViewport();
  await expect(page.getByText("$0.012 of $5.00")).toBeVisible();
  await expect(page.getByText("1 of 10", { exact: true })).toBeVisible();
  await expect(page.getByText(/2 of 10 research attempts/)).toBeVisible();
  await pause.click();
  await expect(page.getByText("Cloud AI paused.", { exact: true })).toBeVisible();
  const limit = page.getByLabel("Monthly limit in US dollars");
  await expect(limit).toHaveAttribute("max", "20");
  await limit.fill("21");
  await page.getByText("Save limit").click();
  expect(calls.byPath("/api/reader/usage").filter((c) => c.method === "PATCH")).toHaveLength(1);
  await limit.fill("2.50");
  await page.getByText("Save limit").click();
  await expect(page.getByText("Monthly limit saved.")).toBeVisible();
  await expect(page.getByText("Resume cloud AI")).toBeVisible();
  await page.locator('main a[href="/sources"]').click();
  await expect(page.getByLabel("Add a note")).toBeVisible();
  await expect(page.getByRole("button", { name: "Photo" })).toHaveCount(0);
  await page.getByLabel("Your world").click();
  await page.getByText("AI usage and controls").click();
  await page.getByText("Resume cloud AI").click();
  await expect(pause).toBeVisible();
  await expect(page.getByText("$0.012 of $2.50")).toBeVisible();
  expect(
    calls
      .byPath("/api/reader/usage")
      .filter((c) => c.method === "PATCH")
      .map((c) => c.body),
  ).toEqual([{ paused: true }, { limit: 2.5 }, { paused: false }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
test("does not show a successful pause if the server rejects it", async ({ page }) => {
  await mockApi(page);
  await page.goto("/world");
  await expect(page.getByRole("button", { name: "Pause cloud AI" })).toBeVisible();
  await page.route("**/api/reader/usage", (route) =>
    route.fulfill({ status: 403, json: { error: "Session expired" } }),
  );
  await page.getByText("Pause cloud AI").click();
  await expect(page.getByRole("alert")).toContainText("Couldn’t confirm");
  await expect(page.getByText("Resume cloud AI")).toHaveCount(0);
});

test.describe("reader limits", () => {
  test.use({ timezoneId: "America/New_York", locale: "en-US", viewport: { width: 360, height: 780 } });
  const reader = {
    state: { ...emptyShelf, first: false, interests: ["Running"], audience: "young" },
    revision: 2,
    lessons: [],
    canManageSources: true,
    canResearch: true,
  };
  const meter = {
    paused: false,
    canManage: true,
    maximum: 20,
    limit: 20,
    estimated: 0.03,
    held: 0,
    neurons: 3000,
    neuronLimit: 9000,
    narrations: 0,
    narrationLimit: 10,
    research: 8,
    researchFailed: 0,
    researchLimit: 10,
    resetsAt: "2026-12-15T00:00:00Z",
    cloudflareLimited: false,
  };

  test("shows a refusal on Today and in Your world, then unlocks after reset without retrying", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-14T23:59:00Z") });
    let usage = { ...meter };
    const calls = await mockApi(page, {
      "/api/reader": () => ({ ...reader, usage }),
      "/api/reader/research": () => {
        usage = { ...usage, research: 9, researchFailed: 1, cloudflareLimited: true };
        return { error: "Cloudflare’s free AI allowance is used up for today. Try again after 00:00 UTC." };
      },
      "/api/reader/usage": () => usage,
    });
    await page.goto("/");
    const create = page.getByRole("button", { name: "Create lesson" });
    await expect(page.getByText("Audience · Young reader")).toBeVisible();
    await create.click();
    const notice = page.getByRole("status").filter({ hasText: "free AI allowance" });
    await expect(notice).toContainText("7:00 PM EST");
    await expect(create).toBeDisabled();
    await expect(page.getByText("Try a shorter", { exact: false })).toHaveCount(0);
    await page.getByRole("link", { name: "See AI usage" }).click();
    await expect(page.locator("#ai-usage")).toContainText("9 of 10 research attempts used today. 1 failed.");
    await expect(page.locator("#ai-usage")).toContainText("outside Primer");
    await expect(page.getByRole("button", { name: "Generate now" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Pause cloud AI" })).toBeEnabled();
    await page.goto("/");
    await expect(create).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    usage = { ...meter, research: 0, neurons: 0, resetsAt: "2026-12-16T00:00:00Z" };
    await page.clock.fastForward(65000);
    await expect(create).toBeEnabled();
    await expect(notice).toHaveCount(0);
    expect(calls.byPath("/api/reader/research")).toHaveLength(1);
  });

  test("labels the attempt ceiling when the monthly estimate is low and AI is on", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-14T17:00:00Z") });
    const usage = { ...meter, research: 10, researchFailed: 2 };
    const calls = await mockApi(page, { "/api/reader": { ...reader, usage }, "/api/reader/usage": usage });
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Create lesson" })).toBeDisabled();
    await expect(page.getByText(/all 10 research attempts today/)).toContainText("7:00 PM EST");
    await expect(page.getByText(/paused|Cloudflare’s free AI/)).toHaveCount(0);
    await expect(page.getByRole("combobox")).toBeEnabled();
    expect(calls.byPath("/api/reader/research")).toHaveLength(0);
  });
});
