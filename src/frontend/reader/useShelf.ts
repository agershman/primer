import { useCallback, useEffect, useRef, useState } from "react";
import type { Lesson, ReaderData, Shelf } from "../../shared/reading";
import type { DailyEdition } from "../../shared/reading-schemas";
import { apiGet, apiPost } from "../utils/api";
export type ClearLessons = (ids: string[]) => Promise<boolean>;
export type Update = (patch: Partial<Shelf>) => void;
// Serialize writes in click order. A stale tab must never overwrite another device's changes.
export function useShelf() {
  const [data, setData] = useState<ReaderData>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(0);
  const clearing = useRef(false);
  const current = useRef<Shelf | null>(null);
  const queue = useRef(Promise.resolve(0));
  useEffect(() => {
    let active = true;
    apiGet<ReaderData>("/reader")
      .then((result) => {
        if (!active) return;
        if (!result.state) throw Error();
        current.current = result.state;
        queue.current = Promise.resolve(result.revision);
        setData(result);
      })
      .catch(() => {
        if (active) setError("Your shelf couldn’t be opened. Your session may have expired.");
      });
    return () => {
      active = false;
    };
  }, []);
  // Refresh only suggestions. A background response must never overwrite a local edit.
  const dailyRevision = useRef(0);
  const refreshDaily = useCallback(async () => {
    const revision = ++dailyRevision.current;
    if (clearing.current || !current.current || current.current.audience === "young") return;
    try {
      const { discoveries, following, morningLesson: morning } = await apiGet<DailyEdition>("/reader/daily?edition=1");
      if (revision === dailyRevision.current)
        setData((prev) => {
          if (!prev || prev.state.audience === "young") return prev;
          const lessons =
            morning && !prev.lessons.some((l) => l.id === morning.id) ? [morning, ...prev.lessons] : prev.lessons;
          return { ...prev, discoveries, following, lessons };
        });
    } catch {
      /* Keep the last successful edition if temporarily offline. */
    }
  }, []);
  useEffect(() => {
    const wake = () => {
      if (!document.hidden) void refreshDaily();
    };
    document.addEventListener("visibilitychange", wake);
    const timer = window.setInterval(wake, 3600000);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.clearInterval(timer);
    };
  }, [refreshDaily]);
  const setAiPaused = useCallback((aiPaused: boolean) => {
    setData((prev) => (prev && prev.aiPaused !== aiPaused ? { ...prev, aiPaused } : prev));
  }, []);
  const update = useCallback<Update>((changes) => {
    if (clearing.current || !current.current) return;
    const state = { ...current.current, ...changes };
    const leavingYoung = current.current.audience === "young" && state.audience !== "young";
    const enteringYoung = current.current.audience !== "young" && state.audience === "young";
    if (enteringYoung) dailyRevision.current++;
    current.current = state;
    setData(
      (prev) =>
        prev &&
        (enteringYoung
          ? { ...prev, state, lessons: [], following: [], discoveries: [], activeJob: undefined }
          : { ...prev, state }),
    );
    setPending((v) => v + 1);
    queue.current = queue.current
      .then(async (revision) => {
        if (revision < 0) return -1;
        try {
          const saved = await apiPost<{ revision: number }>("/reader/state", { state, revision });
          // Young reader responses omit personal content. Wait for the new audience
          // to be saved, then restore only the missing lists, never queued edits.
          if (leavingYoung && current.current?.audience !== "young") {
            try {
              const restored = await apiGet<ReaderData>("/reader");
              setData((prev) => {
                if (!prev || prev.state.audience === "young") return prev;
                const ids = new Set(prev.lessons.map((lesson) => lesson.id));
                return {
                  ...prev,
                  following: restored.following,
                  discoveries: restored.discoveries,
                  activeJob: restored.activeJob,
                  lessons: [...prev.lessons, ...restored.lessons.filter((lesson) => !ids.has(lesson.id))],
                };
              });
            } catch {
              setError("Reading preferences saved. Reload to see your lessons and sources.");
            }
          }
          return saved.revision;
        } catch (e) {
          setError(
            String(e).includes("409")
              ? "Another device saved changes first. Your latest edits here are unsaved."
              : "Changes couldn’t be saved. Copy any new notes before reloading.",
          );
          return -1;
        }
      })
      .finally(() => setPending((v) => v - 1));
  }, []);
  useEffect(() => {
    if (!pending && !(data && error)) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending, error, data]);
  const clear: ClearLessons = async (ids) => {
    if (!current.current || clearing.current || pending || error || !ids.length) return false;
    clearing.current = true;
    dailyRevision.current++;
    setPending((v) => v + 1);
    try {
      const revision = await queue.current;
      if (revision < 0) return false;
      const result = await apiPost<{ state: Shelf; revision: number }>("/reader/lessons/clear", { revision, ids });
      current.current = result.state;
      queue.current = Promise.resolve(result.revision);
      const removed = new Set(ids);
      setData((prev) => prev && { ...prev, ...result, lessons: prev.lessons.filter((l) => !removed.has(l.id)) });
      return true;
    } catch {
      setError("Couldn’t confirm which lessons were cleared. Reload to check the latest edition.");
      return false;
    } finally {
      clearing.current = false;
      setPending((v) => v - 1);
    }
  };
  function include(lesson: Lesson) {
    setData((prev) => prev && { ...prev, lessons: [lesson, ...prev.lessons.filter((l) => l.id !== lesson.id)] });
  }
  return { data, update, include, error, pending, refreshDaily, setAiPaused, clear, clearing: clearing.current };
}
