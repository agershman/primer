// Keep a future reader route from silently restoring the old check-then-charge
// pattern, or sending cloud work around the shared pause and budget check.
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { readerMonthlyMaximum } from "../../src/worker/db/reader-budget";

it("keeps the private deployment's new-user default aligned with the reader ceiling", async () => {
  const template = await readFile("wrangler.personal.example.toml", "utf8");
  expect(template).toContain('BUDGET_CAP_MONTHLY = "' + readerMonthlyMaximum + '"');
  expect(readerMonthlyMaximum).toBe(20);
});
it("routes every reader inference stage through the reservation ledger", async () => {
  for (const [file, dispatch] of [
    ["services/reading", "client.generateJson("],
    ["routes/reading", "generateTtsResponse("],
    ["routes/reader-sources", ".convert(c.env, hold)"],
  ]) {
    const src = await readFile("src/worker/" + file + ".ts", "utf8");
    expect(src, file).toMatch(/await reserveReaderCall\(/);
    expect(src.indexOf(dispatch), file).toBeGreaterThan(src.indexOf("await reserveReaderCall("));
    expect(src, file).not.toMatch(/\b(?:recordAudioUsage|recordTokenUsage|isBudgetExceeded)\(/);
  }
});
