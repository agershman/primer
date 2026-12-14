import type { ReaderUsage } from "./reader-sources.js";

export function cloudflareLimit(reset = "00:00 UTC") {
  return "Cloudflare’s free AI allowance is used up for today. Try again after " + reset + ".";
}

// The Worker gives API clients a UTC fallback. The reader uses the same reasons
// with the reset time in the device's time zone.
export function researchBlock(usage: ReaderUsage, reset = "00:00 UTC") {
  if (usage.paused) return "Cloud AI is paused in Your world.";
  if (usage.estimated >= usage.limit) return "Research is paused at the monthly limit.";
  if (usage.cloudflareLimited) return cloudflareLimit(reset);
  if (usage.research >= usage.researchLimit)
    return "You’ve used all " + usage.researchLimit + " research attempts today. Try again after " + reset + ".";
  if (usage.neuronLimit && (usage.neurons ?? 0) >= usage.neuronLimit)
    return "Primer’s daily AI allowance is used up. Try again after " + reset + ".";
}
