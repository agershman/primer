import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { emptyShelf } from "../../src/shared/reading";
import { clearGeneratedLessons } from "../../src/worker/db/reading";
import { makeFakeD1 } from "../helpers/d1-fake";

it("mounts manual generation and clearing behind the reader owner gate on both deployments", async () => {
  const routes = await readFile("src/worker/routes/reading.ts", "utf8");
  for (const path of ["/reader/morning", "/reader/lessons/clear"])
    expect(routes).toContain(`readingRoutes.post("${path}", requireAdmin,`);
  for (const file of ["index", "personal"])
    expect(await readFile(`src/worker/${file}.ts`, "utf8")).toContain('route("/api", readingRoutes)');
  expect(routes).toContain("c.executionCtx.waitUntil(work)");
  expect(routes).toContain("return { lesson, error }");
});

it("refuses stale or mixed IDs before any destructive statements are prepared", async () => {
  const db = makeFakeD1();
  try {
    await db.exec(
      "CREATE TABLE reading_shelves(user_id TEXT, state TEXT, revision INTEGER); CREATE TABLE reading_lessons(user_id TEXT,id TEXT);",
    );
    await db.prepare("INSERT INTO reading_shelves VALUES (?,?,?)").bind("one", JSON.stringify(emptyShelf), 4).run();
    await db.exec("INSERT INTO reading_lessons VALUES ('one','ours'),('two','theirs')");
    const clear = (rev: number, ids: string[]) => clearGeneratedLessons(db as unknown as D1Database, "one", rev, ids);
    expect(await clear(3, ["ours"])).toBeNull();
    expect(await clear(4, ["ours", "theirs"])).toBeNull();
    expect(await clear(4, ["ours", "flight"])).toBeNull();
    expect(await db.prepare("SELECT count(*) AS n FROM reading_lessons").first()).toEqual({ n: 2 });
  } finally {
    db.raw.close();
  }
});
