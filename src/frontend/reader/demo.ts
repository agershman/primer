import { emptyShelf, type Shelf } from "../../shared/reading";

// Vite's local demo has no Worker. Keep data on its own origin.
export function demoRequest(method: string, path: string, body?: unknown) {
  const key = "primer:reader-preview";
  const previous = JSON.parse(localStorage.getItem(key) ?? "null") ?? { state: emptyShelf, revision: 0 };
  if (method === "GET" && path === "/reader")
    return { ...previous, lessons: [], canResearch: false, canManageSources: false };
  if (method === "POST" && path === "/reader/state") {
    const { state, revision } = body as { state: Shelf; revision: number };
    if (previous.revision !== revision) throw Error("409");
    localStorage.setItem(key, JSON.stringify({ state, revision: revision + 1 }));
    return { revision: revision + 1 };
  }
  throw Error("Unavailable in the local demo");
}
