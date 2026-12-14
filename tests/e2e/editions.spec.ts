import { test, expect } from "@playwright/test";
import { collection } from "../../src/shared/collection";
import { emptyShelf } from "../../src/shared/reading";
import { topicQuestion } from "../../src/shared/edition";
import { mockApi } from "./api-mocks";

const state = { ...emptyShelf, first: false, interests: ["Running", "Panthers football"] };
const older = {
  ...collection[0],
  id: "stride",
  trail: "Physical Movement",
  origin: topicQuestion("Running", []),
  generated: true,
  title: "One step at a time",
};
const lesson = {
  ...older,
  id: "game",
  trail: "American Football",
  interest: "Panthers football",
  title: "How a defense reads the play",
};
const reader = { state, revision: 1, lessons: [older], canResearch: true, canManageSources: true };
const id = "e2127c96-0a24-44a8-b9c6-253a71dd762a";
test.use({ viewport: { width: 360, height: 800 } });
test("an in-flight job follows navigation, survives refresh and opens once from Trails", async ({ page }) => {
  let done = false,
    started = false;
  const calls = await mockApi(page, {
    "/api/reader": () => ({ ...reader, activeJob: started ? id : undefined }),
    "/api/reader/research": () => {
      started = true;
      return { job: id, stage: "references" };
    },
    ["/api/reader/jobs/" + id]: () => (done ? { lesson } : { job: id, stage: "prose" }),
  });
  await page.goto("/");
  await page.getByText("Create lesson").click();
  await expect(page.getByRole("status").filter({ hasText: "keep browsing" })).toBeVisible();
  await page.getByRole("navigation").getByText("Trails").click();
  await expect(page.getByRole("heading", { name: "Running", exact: true })).toBeVisible();
  await expect(page.getByText("Photography", { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(/Writing…/)).toBeVisible();
  done = true;
  await page.getByRole("link", { name: /Ready · How a defense/ }).click();
  await expect(page.getByRole("heading", { name: lesson.title })).toBeVisible();
  expect(calls.byPath("/api/reader/research")).toHaveLength(1);
  await page.getByRole("navigation").getByText("Trails").click();
  await expect(page.getByRole("heading", { name: "Panthers football", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /One step at a time/ }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
test("Go deeper is explicit and reopens a stored article with no second request", async ({ page }) => {
  const dive = {
    title: "Reading the field",
    body: "## A different perspective\nThe original source has more detail. [1]",
    sources: older.sources,
  };
  const calls = await mockApi(page, { "/api/reader": reader, "/api/reader/deeper": { lesson: { ...older, dive } } });
  await page.goto("/read/stride");
  await expect(page.getByRole("button", { name: "Simpler" })).toHaveCount(0);
  expect(calls.byPath("/api/reader/deeper")).toHaveLength(0);
  await page.getByRole("button", { name: "Go deeper" }).click();
  await expect(page.getByRole("heading", { name: "A different perspective" })).toBeVisible();
  await page.getByRole("button", { name: "Collapse deep dive" }).click();
  await page.getByRole("button", { name: /Read deep dive/ }).click();
  expect(calls.byPath("/api/reader/deeper")).toHaveLength(1);
  await expect(page.getByRole("link", { name: /Source 1/ }).first()).toBeVisible();
});
test("authenticated install manifest and native prompt are available from Your world", async ({ page }) => {
  await mockApi(page);
  await page.goto("/world");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("crossorigin", "use-credentials");
  await page.evaluate(() => {
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: async () => {
        document.title = "Prompt opened";
      },
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    window.dispatchEvent(event);
  });
  await page.getByRole("button", { name: "Install Primer" }).click();
  await expect(page).toHaveTitle("Prompt opened");
  await expect(page.getByRole("button", { name: "Install Primer" })).toHaveCount(0);
});

test("Young reader keeps an empty edition personal and only opens samples on request", async ({ page }) => {
  const saved = { ...state, audience: "young", featured: "flight", level: "simple" };
  const calls = await mockApi(page, { "/api/reader": { ...reader, state: saved, lessons: [] } });
  await page.goto("/");
  await expect(page.getByText("Young reader", { exact: true })).toBeVisible();
  await expect(page.getByText(/Running and Panthers football/)).toBeVisible();
  await expect(page.getByText("How to catch a bird in flight")).toHaveCount(0);
  await expect(page.getByText("Create lesson")).toHaveCount(0);
  await page.getByRole("navigation").getByText("Trails").click();
  await expect(page.getByText("How to catch a bird in flight")).toHaveCount(0);
  await expect(page.getByText("Photography")).toHaveCount(0);
  await page.getByText("Browse sample lessons").click();
  await expect(page.getByRole("heading", { name: "Sample lessons" })).toBeVisible();
  await page.getByText("How to catch a bird in flight").click();
  await expect(page.getByText(/Sample lesson · Photography/i)).toBeVisible();
  await page.getByRole("navigation").getByText("Today").click();
  await page.reload();
  await expect(page.getByText("Young reader", { exact: true })).toBeVisible();
  await expect(page.getByText("How to catch a bird in flight")).toHaveCount(0);
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
  expect(calls.byPath("/api/reader/morning")).toHaveLength(0);
  expect(calls.byPath("/api/reader/state")).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test("switching audiences restores lessons and sources from the server without a manual refresh", async ({ page }) => {
  let young = true;
  const calls = await mockApi(page, {
    "/api/reader": () =>
      young
        ? { ...reader, state: { ...state, audience: "young" }, lessons: [] }
        : { ...reader, following: [{ id: "garden", kind: "publication", enabled: true, label: "Gardening" }] },
    "/api/reader/state": ({ state, revision }: typeof reader) => {
      young = String(state.audience) === "young";
      return { revision: revision + 1 };
    },
  });
  await page.goto("/");
  await page.getByRole("link", { name: "Reading preferences" }).click();
  await expect(page.getByLabel("Audience")).toBeInViewport();
  await page.getByLabel("Audience").selectOption("adult");
  await page.getByRole("navigation").getByText("Today").click();
  await expect(page.getByRole("heading", { name: older.title })).toBeVisible();
  await expect(page.getByText("Sources (1)")).toBeVisible();
  await page.getByLabel("Your world").click();
  await page.getByLabel("Audience").selectOption("young");
  await page.getByRole("navigation").getByText("Today").click();
  await expect(page.getByText("Young reader", { exact: true })).toBeVisible();
  await expect(page.getByText(older.title)).toHaveCount(0);
  await expect(page.getByText("Sources (1)")).toHaveCount(0);
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
});
