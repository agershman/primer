export const levels = [
  ["simple", "Simpler"],
  ["regular", "Standard"],
  ["deep", "Go deeper"],
] as const;
export const profiles = [
  ["general", "No preference"],
  ["young", "Young reader"],
  ["teen", "Teen"],
  ["adult", "Adult"],
] as const;
export const purposes = [
  ["context", "Guide my edition"],
  ["reference", "Reference only"],
  ["later", "Explore later"],
] as const;

export function audienceLabel(audience?: (typeof profiles)[number][0]) {
  if (!audience || audience === "general") return "";
  return profiles.find(([id]) => id === audience)?.[1] ?? "";
}
