import { expect, test } from "@playwright/test";
import { collection } from "../../src/shared/collection";
import { emptyShelf } from "../../src/shared/reading";
import { mockApi } from "./api-mocks";

const source = { id: "feed1", label: "Local Garden", kind: "publication", enabled: true };
const excerpt = {
  title: "Winter fruit",
  text: "Winter fruit\n\nA community garden planted fruit trees and recorded the dates of the first frost each year.",
  url: "https://example.org/fruit",
};
const reader = { state: emptyShelf, revision: 0, lessons: [], canResearch: true, canManageSources: true };
const result = { lesson: { ...collection[0], id: "learn", generated: true, title: "A closer look at the subject" } };
test.use({ viewport: { width: 360, height: 800 } });

test("adding a new interest offers a real question immediately without charging on page load", async ({ page }) => {
  const calls = await mockApi(page, { "/api/reader/research": result });
  await page.goto("/world");
  await page.getByLabel("New interest").fill("Ancient navigation");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("navigation").getByText("Today").click();
  await expect(page.getByRole("heading", { name: /Ancient navigation/ })).toBeVisible();
  await expect(page.getByText("Read the lesson")).toHaveCount(0);
  await expect(page.getByText("Illustrated collection", { exact: true })).toHaveCount(0);
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
  await page.getByText("Edit question").click();
  await page.getByLabel("Lesson question").fill("How did sailors find north?");
  await page.getByText("Create lesson").dblclick();
  await expect(page.getByRole("heading", { name: result.lesson.title })).toBeVisible();
  expect(calls.byPath("/api/reader/research")).toHaveLength(1);
  expect(calls.byPath("/api/reader/research")[0].body).toEqual({
    interest: "Ancient navigation",
    question: "How did sailors find north?",
    id: expect.any(String),
    audience: "general",
  });
});

test("an on-demand publication works without a previous lesson, saved note, daily watch or reload", async ({
  page,
}) => {
  const path = "/api/reader/sources/feed1/preview";
  const calls = await mockApi(page, {
    "/api/reader": { ...reader, following: [source] },
    [path]: { excerpts: [{ title: "Headline", text: "Too short" }, excerpt] },
    "/api/reader/research": result,
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: source.label })).toBeVisible();
  expect(calls.byPath(path)).toHaveLength(0);
  await page.getByText("See excerpts now").click();
  await expect(page.getByText(/Too short for a lesson/)).toBeVisible();
  await expect(page.getByText("Create lesson")).toHaveCount(0);
  await page.getByLabel("Choose an excerpt").selectOption("1");
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.getByText("Create lesson").click();
  await expect(page.getByRole("heading", { name: result.lesson.title })).toBeVisible();
  expect(calls.byPath("/api/reader/research")[0].body).toMatchObject({ excerpt });
});

test("selecting a note never mixes its text into public research", async ({ page }) => {
  const note = { id: "test-note", text: excerpt.text, purpose: "context", added: "2026-01-01", until: null };
  const calls = await mockApi(page, {
    "/api/reader": { ...reader, state: { ...emptyShelf, interests: ["Railways"], notes: [note] } },
    "/api/reader/research": { error: "Research is paused at the monthly limit." },
  });
  await page.goto("/");
  await expect(page.getByText(/No web search/)).toBeVisible();
  await page.getByText("Create lesson").click();
  await expect(page.getByRole("alert")).toContainText("monthly limit");
  expect(calls.byPath("/api/reader/research")[0].body).toMatchObject({ noteId: note.id });
  await page.getByLabel("Learn from").selectOption({ label: "Railways" });
  await expect(page.getByText(/Public topics only/)).toBeVisible();
  await page.getByText("Create lesson").click();
  await expect(page.getByRole("alert")).toContainText("monthly limit");
  expect(calls.byPath("/api/reader/research")[1].body).toEqual({
    id: expect.any(String),
    audience: "general",
    interest: "Railways",
    question: expect.stringContaining("Railways"),
  });
});

test("a daily source shows its matched interest before any AI call and respects pause", async ({ page }) => {
  const calls = await mockApi(page, {
    "/api/reader": {
      ...reader,
      aiPaused: true,
      state: { ...emptyShelf, interests: ["fruit"] },
      following: [{ ...source, daily: true }],
      discoveries: [{ ...excerpt, id: source.id, publication: source.label }],
    },
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /explain about fruit/ })).toBeVisible();
  await expect(page.getByText("Cloud AI is paused")).toBeVisible();
  await expect(page.getByText("Create lesson")).toHaveCount(0);
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
});

test("the opt-in morning schedule is independent of audience", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/world");
  const mode = page.getByLabel("When should Primer write?");
  await expect(mode).toHaveValue("off");
  await mode.selectOption("daily");
  await expect(mode).toHaveValue("daily");
  await page.getByLabel("Audience").selectOption("young");
  await expect(mode).toHaveValue("daily");
  await page.getByLabel("Audience").selectOption("adult");
  await expect(mode).toHaveValue("daily");
  await mode.selectOption("off");
  await page.getByLabel("Audience").selectOption("young");
  await expect(mode).toHaveValue("off");
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
});
test("a tab already open on the day's collection displays the finished morning lesson on wake", async ({ page }) => {
  const today = "2026-12-14";
  await page.clock.setFixedTime(new Date("2026-12-14T12:00:00Z"));
  await mockApi(page, {
    "/api/reader": {
      ...reader,
      state: {
        ...emptyShelf,
        morning: "interests",
        interests: ["Tides"],
        first: false,
        edition: today,
        featured: "flight",
      },
    },
    "/api/reader/daily": {
      following: [],
      discoveries: [],
      morningLesson: { ...result.lesson, id: "morning-" + today, date: today },
    },
  });
  await page.goto("/");
  await expect(page.getByText("Your morning lesson")).toHaveCount(0);
  await expect(page.getByText("Create lesson")).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByText("Your morning lesson").click();
  await expect(page.getByRole("heading", { name: result.lesson.title })).toBeVisible();
});

test("Generate now opens one lesson and a confirmed clear preserves the selection and schedule", async ({ page }) => {
  const state = { ...emptyShelf, interests: ["Photography"] };
  const calls = await mockApi(page, {
    "/api/reader": { ...reader, state },
    "/api/reader/morning": result,
    "/api/reader/lessons/clear": { state: { ...state, first: false }, revision: 2 },
  });
  await page.goto("/world#morning");
  await expect(page.getByLabel("When should Primer write?")).toHaveValue("off");
  await page.getByRole("button", { name: "Generate now" }).click();
  await expect(page.getByRole("heading", { name: result.lesson.title })).toBeVisible();
  expect(calls.byPath("/api/reader/morning")).toHaveLength(1);
  expect(calls.byPath("/api/reader/morning")[0].body).toEqual({ id: expect.any(String), mode: "interests" });
  await page.getByText("Manage generated lessons").click();
  const remove = page.getByRole("button", { name: "Clear lesson", exact: true });
  page.once("dialog", (d) => d.dismiss());
  await remove.click();
  expect(calls.byPath("/api/reader/lessons/clear")).toHaveLength(0);
  let message = "";
  page.once("dialog", async (d) => {
    message = d.message();
    await d.accept();
  });
  await remove.click();
  await expect(page.getByText("One lesson cleared.")).toBeVisible();
  expect(message).toContain(result.lesson.title);
  expect(calls.byPath("/api/reader/lessons/clear")[0].body).toEqual({ ids: ["learn"], revision: 1 });
  await expect(page.getByLabel("When should Primer write?")).toHaveValue("off");
  await expect(page.getByText("No generated lessons yet.")).toBeVisible();
  await page.getByLabel("When should Primer write?").selectOption("interests");
  await expect
    .poll(() => calls.byPath("/api/reader/state").at(-1)?.body)
    .toMatchObject({ revision: 2, state: { interests: ["Photography"] } });
  await page.getByRole("navigation").getByText("Trails").click();
  await expect(page.getByText(result.lesson.title)).toHaveCount(0);
  await expect(page.getByText("How to catch a bird in flight")).toHaveCount(0);
  await page.getByRole("navigation").getByText("Today").click();
  await expect(page.getByRole("button", { name: "Create lesson" })).toBeVisible();
  await expect(page.getByText("Illustrated collection")).toHaveCount(0);
  await expect(page.getByText("How to catch a bird in flight")).toHaveCount(0);
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
});
test("protects saved lessons by default and can include watches for one run without enabling the schedule", async ({
  page,
}) => {
  const saved = { ...result.lesson, id: "keep", title: "A saved story" };
  const state = { ...emptyShelf, interests: ["Stars"], saved: ["keep"] };
  const calls = await mockApi(page, {
    "/api/reader": { ...reader, state, following: [{ ...source, daily: true }], lessons: [result.lesson, saved] },
    "/api/reader/morning": { error: "No new material yet." },
    "/api/reader/lessons/clear": { state, revision: 1 },
  });
  await page.goto("/world");
  await expect(page.getByLabel("Choose what to clear")).toHaveValue("unsaved");
  const sources = page.getByLabel("Check my daily sources now");
  await expect(sources).not.toBeChecked();
  await sources.check();
  await page.getByText("Generate now").click();
  await expect(page.getByRole("alert")).toContainText("No new material");
  expect(calls.byPath("/api/reader/morning")[0].body).toMatchObject({ mode: "daily" });
  expect(calls.byPath("/api/reader/state")).toHaveLength(0);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Clear lesson", exact: true }).click();
  await expect(page.getByText("One lesson cleared.")).toBeVisible();
  expect(calls.byPath("/api/reader/lessons/clear")[0].body).toEqual({ ids: ["learn"], revision: 0 });
  await page.getByRole("navigation").getByText("Saved").click();
  await expect(page.getByText("A saved story")).toBeVisible();
});
