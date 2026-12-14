// Retired bookmarks stay useful. Never forward old search parameters (they
// can contain private context) into a question or an external request.
export function readerDestination(path: string, hash: string) {
  const section = path.split("/")[1];
  if (path === "/world" && hash.startsWith("#inbox=")) return "/sources" + hash;
  switch (section) {
    case "work":
    case "integrations":
      return "/sources";
    case "admin":
      return path.startsWith("/admin/sources") ? "/sources" : "/world";
    case "analytics":
    case "settings":
    case "help":
    case "profile":
    case "onboarding":
      return "/world";
    case "bookmarks":
    case "archive":
    case "briefing":
    case "briefings":
      return "/saved";
    case "concept":
    case "concepts":
    case "explore":
      return "/trails";
    case "calibrate":
    case "calibration":
      return "/review";
    default:
      return null;
  }
}
