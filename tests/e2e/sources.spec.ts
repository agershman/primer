import { expect, test } from "@playwright/test";
import { emptyShelf } from "../../src/shared/reading";
import { mockApi } from "./api-mocks";

const item = {
  url: "https://example.org/peas",
  title: "Growing peas",
  text: "Peas grow on vines. A gardener can give the plants support by making a trellis with wood and string.",
};
test("a pasted address stays private until opened and can be saved separately from following", async ({ page }) => {
  const calls = await mockApi(page, {
    "/api/reader/inspect": { ...item, kind: "article", feed: "https://example.org/rss" },
  });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/sources");
  await expect(page.getByLabel("Add a note")).toBeVisible();
  await page.getByLabel("Add a note").fill("example.org/peas");
  expect(calls.byPath("/api/reader/inspect")).toHaveLength(0);
  await page.getByText("Read link & find updates").click();
  await page.getByText("Follow example.org").click();
  await expect(page.getByText("Added to Following")).toBeVisible();
  expect(calls.byPath("/api/reader/inspect")[0].body).toEqual({ url: item.url });
  expect(calls.byPath("/api/reader/state")).toHaveLength(0);
  await page.getByRole("button", { name: "Use this passage" }).click();
  await expect(page.getByText(/Choose Add note below/)).toBeVisible();
  await expect(page.getByLabel("Add a note")).toHaveValue(item.text);
  await page.getByText("Save & ask about this").click();
  await expect(page.getByLabel("Your question")).toBeVisible();
  expect(calls.byPath("/api/reader/state")[0].body).toMatchObject({
    state: { notes: [{ text: item.text, source: { label: item.title, url: item.url } }] },
  });
  expect(calls.byPath("/api/reader/research")).toHaveLength(0);
});
test("search the catalog, connect a specific account and opt into daily checks", async ({ page }) => {
  let daily = false;
  const calls = await mockApi(page, {
    "/api/reader/accounts": { id: "acc-test" },
    "/api/reader/sources": () => ({
      canManage: true,
      accountsEnabled: true,
      sources: [{ id: "acc-test", kind: "account", label: "Garden club", enabled: true, daily }],
    }),
    "/api/reader/daily/acc-test": () => {
      daily = true;
      return { ok: true };
    },
  });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/sources");
  await page.getByRole("button", { name: "Services" }).click();
  await page.getByLabel("Search services").fill("school");
  await expect(page.getByText("Classroom & Canvas")).toBeVisible();
  await page.getByLabel("Search services").clear();
  await page.getByRole("button", { name: "Accounts" }).click();
  await expect(page.getByText("Classroom & Canvas")).toHaveCount(0);
  await page.getByText("Slack", { exact: true }).click();
  await page.getByLabel("Channel link or ID").fill("C12345678");
  await page.locator("input[type=password]").fill("sample-test-token");
  await page.getByLabel("Display name").fill("Garden club");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.getByText("Check and connect").click();
  await expect(page.getByText("Garden club")).toBeVisible();
  expect(calls.byPath("/api/reader/accounts")[0].body).toMatchObject({ service: "slack", scope: "C12345678" });
  await expect(page.getByLabel("Keep me up to date")).not.toBeChecked();
  await page.getByLabel("Keep me up to date").check();
  await expect(page.getByLabel("Keep me up to date")).toBeChecked();
  expect(calls.byPath("/api/reader/daily/acc-test")[0].body).toEqual({ enabled: true });
});
test("an installed web share opens a one-use draft without uploading or saving it", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/sources");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.evaluate(() => {
    const form = document.createElement("form");
    form.action = "/share";
    form.method = "post";
    form.enctype = "multipart/form-data";
    const input = document.createElement("input");
    input.type = "file";
    input.name = "attachment";
    const transfer = new DataTransfer();
    transfer.items.add(new File(["x".repeat(3999) + "🌱 garden"], "draft.txt", { type: "text/plain" }));
    input.files = transfer.files;
    form.append(input);
    document.body.append(form);
    form.submit();
  });
  await expect(page.getByText("draft.txt", { exact: true })).toBeVisible();
  await page.getByText("Read file", { exact: true }).click();
  await page.getByLabel("Choose an excerpt").selectOption("1");
  await expect(page.getByLabel("Add a note")).toHaveValue("🌱 garden");
  expect(await page.evaluate(async () => (await (await caches.open("primer-share-v1")).keys()).length)).toBe(0);
  expect(calls.byPath("/api/reader/import")).toHaveLength(0);
  expect(calls.byPath("/api/reader/state")).toHaveLength(0);
});
test("pausing removes the daily suggestion without reloading the shelf", async ({ page }) => {
  const source = { id: "garden", label: "Garden club", enabled: true, daily: true, kind: "publication" };
  await mockApi(page, {
    "/api/reader": {
      state: { ...emptyShelf, first: false },
      revision: 0,
      lessons: [],
      canManageSources: true,
      discoveries: [{ ...item, id: source.id, publication: source.label }],
    },
    "/api/reader/sources": () => ({ canManage: true, sources: [source] }),
    "/api/reader/sources/garden": () => {
      source.enabled = false;
      return { ok: true };
    },
  });
  await page.goto("/");
  await page.getByRole("link").filter({ hasText: item.title }).click();
  await expect(page.getByLabel("Add a note")).toHaveValue(item.text);
  await page.getByRole("button", { name: "Following" }).click();
  await page.getByText("Pause", { exact: true }).click();
  await expect(page.getByText("Resume")).toBeVisible();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page.getByText("From your sources")).toHaveCount(0);
});

test("pasting a channel link suggests a prefilled connection without fetching the private URL", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/sources");
  const link = "https://garden.slack.com/archives/C12345678/p123456?private=ignored";
  await page.getByLabel("Add a note").fill(link);
  await expect(page.getByText("Read link & find updates")).toHaveCount(0);
  await page.getByRole("button", { name: "Connect Slack" }).click();
  await expect(page.getByLabel("Channel link or ID")).toHaveValue("C12345678");
  await page.getByRole("button", { name: "Add source" }).click();
  await expect(page.getByLabel("Add a note")).toHaveValue(link);
  expect(calls.byPath("/api/reader/inspect")).toHaveLength(0);
  expect(calls.byPath("/api/reader/accounts")).toHaveLength(0);
  expect(calls.byPath("/api/reader/state")).toHaveLength(0);
});
