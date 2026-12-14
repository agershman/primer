import { collection } from "../../src/shared/collection";
// Public research requires a second, explicit action. Picking a related
// lesson or importing an OS share must never send personal text for lookup.
import { expect, test } from "@playwright/test";
import { emptyShelf } from "../../src/shared/reading";
import { mockApi } from "./api-mocks";

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "America/New_York" });
const fixture = { state: emptyShelf, lessons: [], revision: 0, canResearch: true };

test("empty shelves keep sample search separate and allow explicit reading, saving and review", async ({ page }) => {
  const calls = await mockApi(page, { "/api/reader": fixture, "/api/reader/state": { revision: 1 } });
  await page.goto("/");
  await page.getByLabel("Your question").fill("How do I photograph birds in flight?");
  await page.getByText("Explore this question").click();
  await expect(page.getByText("Research this question")).toBeVisible();
  await expect(page.getByText("Related lesson")).toHaveCount(0);
  await expect(page.getByText("Surprise me")).toHaveCount(0);
  await page.getByRole("navigation").getByText("Trails").click();
  await page.getByText("Browse sample lessons").click();
  await page.getByText("How to catch a bird in flight").click();
  await expect(page.getByRole("heading", { name: "How to catch a bird in flight" })).toBeVisible();
  await page.getByText("Go deeper").click();
  await expect(page.getByText("A closer look")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("How do we know?", { exact: false }).click();
  await expect(page.getByText("Nikon · Understanding shutter speed")).toBeVisible();
  await page.getByLabel("Your answer").fill("The wings move farther.");
  await page.getByText("Show the answer").click();
  await page.getByText("Try tomorrow").click();
  await expect(page.getByText(/Next review on/)).toBeVisible();
  await page.getByRole("navigation").getByText("Saved").click();
  await expect(page.getByText("How to catch a bird in flight")).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
});
test("shared text becomes an editable draft until confirmed", async ({ page }) => {
  const calls = await mockApi(page, { "/api/reader": fixture, "/api/reader/state": { revision: 1 } });
  await page.goto("/world#inbox=moon%20phases");
  await expect(page.getByLabel("Add a note")).toHaveValue("moon phases");
  expect(calls.byPath("/api/reader/state")).toHaveLength(0);
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText("Note added.")).toBeVisible();
  await expect(page.getByText("See it on Today")).toBeVisible();
  await expect.poll(() => calls.byPath("/api/reader/state").length).toBe(1);
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
});
test("an extended absence offers a related lesson and a path back", async ({ page }) => {
  await mockApi(page, {
    "/api/reader": {
      ...fixture,
      lessons: collection.slice(0, 2).map((l) => ({ ...l, generated: true })),
      state: {
        ...emptyShelf,
        first: false,
        last: "2025-01-01",
        history: { flight: { seen: "2025-01-01", due: "2025-01-02", stage: 0, tries: 1 } },
      },
    },
    "/api/reader/state": { revision: 1 },
  });
  await page.goto("/");
  await expect(page.getByText("Welcome back.")).toBeVisible();
  await expect(page.getByText("When blur tells the story")).toBeVisible();
  await page.getByText("Pick up there").click();
  await expect(page).toHaveURL(/\/read\/flight$/);
});
