import { expect, test } from "@playwright/test";
import { mockApi } from "./api-mocks";

test("preferences, reading level and cost controls are part of Your world", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/");
  await page.getByLabel("Your world").click();
  await page.getByLabel("New interest").fill("Birdwatching");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("button", { name: "Birdwatching" })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Monthly limit in US dollars").fill("3.50");
  await page.getByText("Save limit").click();
  await expect(page.getByText("Monthly limit saved.")).toBeVisible();
  expect(calls.byPath("/api/reader/usage").at(-1)).toMatchObject({ method: "PATCH", body: { limit: 3.5 } });
  await page.getByLabel("Audience").selectOption("young");
  await expect(page.getByRole("button", { name: "Simpler", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.locator('main a[href="/sources"]').click();
  await expect(page.getByLabel("Add a note")).toBeVisible();
  await expect(page.getByRole("button", { name: "Following" })).toHaveCount(0);
  expect(calls.byPath("/api/reader/sources")).toHaveLength(0);
});

test("follow, choose and attribute a passage before asking about it", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const feed = { id: "garden", label: "Garden notes", enabled: true, kind: "publication" };
  const item = {
    title: "Growing peas",
    url: "https://example.org/peas",
    text: "Growing peas\n\nSome gardeners use trellises to support pea vines. The plants climb by curling their tendrils around a support.",
  };
  const path = "/api/reader/sources";
  let added = false;
  const calls = await mockApi(page, {
    [path]: (_: unknown, method: string) => {
      if (method === "POST") added = true;
      return { canManage: true, sources: added ? [feed] : [] };
    },
    [path + "/garden"]: ({ enabled }: { enabled: boolean }) => {
      feed.enabled = enabled;
      return { ok: true };
    },
    [path + "/garden/preview"]: { excerpts: [item] },
    "/api/reader/research": { error: "Check the passage." },
  });
  await page.goto("/admin/sources");
  await page.getByRole("button", { name: "Following" }).click();
  await page.getByLabel("RSS or Atom feed").fill("https://example.org/feed.xml");
  await page.getByLabel(/Publication name/).fill("Garden notes");
  await page.getByRole("button", { name: "Follow", exact: true }).click();
  await page.getByText("Pause", { exact: true }).click();
  await expect(page.getByText("See excerpts")).toHaveCount(0);
  await page.getByText("Resume").click();
  expect(calls.byPath(path + "/garden/preview")).toHaveLength(0);
  await page.getByText("See excerpts").click();
  await page.getByText("Use this passage").click();
  await expect(page.getByLabel("Add a note")).toHaveValue(item.text);
  expect(calls.byPath("/api/reader/state")).toHaveLength(0);
  await page.getByText("Reference only").click();
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByRole("link", { name: item.title })).toHaveAttribute("href", item.url);
  await page.getByText("Ask about this passage").click();
  await page.getByLabel("Your question").fill("What is a tendril?");
  await page.getByText("Explore this question").click();
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
  await page.getByText("Learn from this passage").click();
  await expect(page.getByRole("alert")).toHaveText("Check the passage.");
  const body = calls.byPath("/api/reader/research")[0].body;
  expect(body).toMatchObject({ noteId: expect.any(String) });
  expect(JSON.stringify(body)).not.toContain(item.url);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
