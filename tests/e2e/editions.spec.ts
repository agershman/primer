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

test("Young reader creates a personal lesson from an empty edition and goes deeper on demand", async ({ page }) => {
  const saved = { ...state, audience: "young", featured: "flight", level: "simple" };
  const created = { ...lesson, audience: "young" };
  const dive = {
    title: "How a defense changes shape",
    audience: "young",
    body: "## Watch the gaps\nThe gaps move as the players move. [1]",
    sources: created.sources,
  };
  const calls = await mockApi(page, {
    "/api/reader": { ...reader, state: saved, lessons: [] },
    "/api/reader/research": { lesson: created },
    "/api/reader/deeper": { lesson: { ...created, dive } },
  });
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Audience · Young reader" })).toBeVisible();
  await expect(page.getByText("How to catch a bird in flight")).toHaveCount(0);
  await expect(page.getByLabel("Learn from")).toHaveValue("interest:Panthers football");
  await page.getByRole("navigation").getByText("Trails").click();
  await expect(page.getByText("Photography")).toHaveCount(0);
  await page.getByText("Browse sample lessons").click();
  await page.getByText("How to catch a bird in flight").click();
  await expect(page.getByText(/Sample lesson · Photography/i)).toBeVisible();
  await page.getByRole("navigation").getByText("Today").click();
  await page.reload();
  await expect(page.getByText("How to catch a bird in flight")).toHaveCount(0);
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
  await page.getByRole("button", { name: "Create lesson" }).click();
  await expect(page.getByRole("heading", { name: lesson.title })).toBeVisible();
  expect(calls.byPath("/api/reader/research")[0].body).toMatchObject({
    interest: "Panthers football",
    audience: "young",
  });
  await page.getByRole("button", { name: "Go deeper" }).click();
  await expect(page.getByRole("heading", { name: dive.title })).toBeVisible();
  await expect(page.getByText("Further reading · Young reader")).toBeVisible();
  await page.getByRole("navigation").getByText("Trails").click();
  await expect(page.getByRole("heading", { name: "Panthers football", exact: true })).toBeVisible();
  expect(calls.byPath("/api/reader/deeper")).toHaveLength(1);
  expect(calls.byPath("/api/reader/morning")).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test("changing reading audience keeps existing lessons and sources and spends nothing", async ({ page }) => {
  const calls = await mockApi(page, {
    "/api/reader": {
      ...reader,
      state: { ...state, audience: "young" },
      following: [{ id: "garden", kind: "publication", enabled: true, label: "Gardening" }],
    },
  });
  await page.goto("/");
  for (const audience of ["adult", "young"]) {
    await page.getByRole("link", { name: /Audience ·/ }).click();
    await expect(page.getByLabel("Audience")).toBeInViewport();
    await page.getByLabel("Audience").selectOption(audience);
    await page.getByRole("navigation").getByText("Today").click();
    await expect(page.getByRole("heading", { name: older.title })).toBeVisible();
    await expect(page.getByText("Sources (1)")).toBeVisible();
    await expect(page.getByText("Create lesson")).toBeVisible();
  }
  expect(calls.byPath("/api/reader")).toHaveLength(1);
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
});

test("a new young reader can ask a public question without a sample match", async ({ page }) => {
  const calls = await mockApi(page, {
    "/api/reader": { ...reader, state: { ...emptyShelf, audience: "young" }, lessons: [] },
    "/api/reader/research": { lesson: { ...older, audience: "young" } },
  });
  await page.goto("/");
  await page.getByLabel("Your question").fill("How do muscles work when we run?");
  await page.getByText("Explore this question").click();
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
  await page.getByText("Research this question").click();
  await expect(page.getByRole("heading", { name: older.title })).toBeVisible();
  expect(calls.byPath("/api/reader/research")[0].body).toMatchObject({ audience: "young" });
});
