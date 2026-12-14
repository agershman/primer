// Permit existing warnings only in their original file and category.
// The default command never writes the baseline. Fix regressions at the source.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const budget = JSON.parse(readFileSync(new URL("./lint-baseline.json", import.meta.url), "utf8"));
const check = spawnSync("biome", ["check", "src", "--reporter=json", "--max-diagnostics=10000"], {
  encoding: "utf8",
  maxBuffer: 32 * 1024 * 1024,
  shell: process.platform === "win32",
});
if (check.error) throw check.error;
if (check.status !== 0) {
  // Use Biome's regular formatter to show actionable suggestions on errors.
  const retry = spawnSync("biome", ["check", "src", "--diagnostic-level=error"], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  process.exit(retry.status || 1);
}
const { diagnostics, summary } = JSON.parse(check.stdout);
const warnings = diagnostics.filter((d) => d.severity === "warning");
if (summary.warnings !== warnings.length) throw Error("Incomplete Biome report. Check the reporter and diagnostic limit.");
let added = 0;
for (const { location, category } of warnings) {
  const path = location.path.replaceAll("\\", "/");
  if (budget[path]?.[category] > 0) {
    budget[path][category]--;
  } else {
    console.error(`${path}:${location.start.line}  ${category}`);
    added++;
  }
}
console.log(`${warnings.length} warnings, ${added} above baseline. Run bun run lint:details for full diagnostics.`);
if (added) process.exitCode = 1;
