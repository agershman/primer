// Adding a trail must not create an unreviewable card, change old identifiers,
// or let expired and reference-only notes silently personalize an edition.
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { sourcePreferences } from "../../src/worker/config/signal-surfaces";
import { lessonText } from "../../src/shared/reading-schemas";
import { collection } from "../../src/shared/collection";
import { chooseLesson, emptyShelf, nextDay, pickEdition, reviewResult, type Shelf } from "../../src/shared/reading";

describe("reading decisions", () => {
  const day = "2026-12-31";
  const note: Shelf["notes"][number] = {
    id: "a",
    added: "2026-12-01",
    purpose: "context",
    text: "moon phases",
    until: day,
  };
  it("validates the editorial collection and links", () => {
    expect(new Set(collection.map((l) => l.id)).size).toBe(collection.length);
    for (const item of collection) {
      expect(lessonText.safeParse(item).success, item.id).toBe(true);
      expect(item.sources.length).toBeGreaterThan(0);
      for (const source of item.sources) expect(new URL(source.url).protocol).toBe("https:");
      expect(item.art).toBeGreaterThan(0);
      expect(item.art).toBeLessThan(9);
    }
  });
  it("matches a specific subject while allowing a miss", () => {
    expect(chooseLesson(collection, "How do I photograph birds in flight?")?.id).toBe("flight");
    expect(chooseLesson(collection, "How do helicopters hover?")).toBeUndefined();
  });
  it("includes a note through its last day and excludes expired and reference-only text", () => {
    const state = { ...emptyShelf, interests: ["Venice"] };
    const edition = (n: typeof note) => pickEdition(collection, { ...state, notes: [n] }, day)?.id;
    expect(edition(note)).toBe("phases");
    expect(edition({ ...note, until: "2026-12-30" })).toBe("canals");
    expect(edition({ ...note, purpose: "reference" })).toBe("canals");
  });
  it("respects skips and favors fresh topics", () => {
    const state = {
      ...emptyShelf,
      interests: ["Photography"],
      muted: ["flight"],
      history: { pan: reviewResult(undefined, day, false, "") },
    };
    expect(pickEdition(collection, state, day)?.id).toBe("stream");
    expect(pickEdition(collection, { ...state, muted: collection.map((l) => l.id) }, day)).toBeUndefined();
  });
  it("schedules reviews by calendar date and resets the interval when an answer is forgotten", () => {
    let result = reviewResult(undefined, day, true, "answer");
    expect(result.due).toBe("2027-01-03");
    for (const interval of [7, 14, 30, 60, 60]) {
      result = reviewResult(result, day, true, "");
      expect(result.due).toBe(nextDay(day, interval));
    }
    expect(reviewResult(result, day, false, "").due).toBe("2027-01-01");
    expect(nextDay("2028-02-28", 1)).toBe("2028-02-29");
  });
});
it("sends every private asset through authentication and keeps preview URLs off", async () => {
  const config = await readFile("wrangler.personal.example.toml", "utf8");
  expect(config).toContain('main = "src/worker/personal.ts"');
  expect(config).toContain("run_worker_first = true");
  expect(config).toContain("preview_urls = false");
  expect(config).toContain('PRIMER_AUTH_MODE = "cloudflare-access"');
  expect(config).not.toMatch(/PRIMER_DEV_USER|ALLOWED_EMAIL_DOMAINS/);
});

it("drops inherited sample maps without discarding a reader’s configured services", () => {
  const stored = {
    channelMappings: { sample: ["old"] },
    externalSources: { sample: true },
    teamMappings: { team: {} },
    github: { username: "reader" },
    slack: { channels: ["chosen"] },
  };
  expect(sourcePreferences(JSON.stringify(stored))).toEqual({ github: stored.github, slack: stored.slack });
  expect(sourcePreferences(null)).toEqual({});
});
