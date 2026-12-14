// Pausing must take effect across the reader and must survive a limit edit.
import { expect, test } from "@playwright/test";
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
