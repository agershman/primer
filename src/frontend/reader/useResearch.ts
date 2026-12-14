import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { researchBlock } from "../../shared/reader-limits";
import type { ReaderUsage } from "../../shared/reader-sources";
import type { DiveInput, ExploreInput, Lesson, ResearchStatus, RunMorningInput } from "../../shared/reading-schemas";
import { apiGet, apiPost } from "../utils/api";
import { useReaderBudget } from "./useReaderBudget";

type Input = Omit<ExploreInput, "id"> | Omit<RunMorningInput, "id"> | Omit<DiveInput, "id">;
const stages: Record<string, string> = {
  queued: "Preparing your edition",
  topics: "Choosing an angle",
  references: "Reading sources",
  draft: "Mapping the evidence",
  prose: "Writing",
  verification: "Checking claims",
  publication: "Saving your lesson",
  illustration: "Illustrating your lesson",
};
const key = "primer.currentJob";
function remember(id?: string) {
  try {
    if (id) sessionStorage.setItem(key, id);
    else sessionStorage.removeItem(key);
  } catch {
    /* Server recovery still works. */
  }
}
export function useEditionJob(
  open: (lesson: Lesson, deeper?: boolean) => void,
  include: (lesson: Lesson) => void,
  ready: boolean,
  activeJob?: string,
  initialUsage?: ReaderUsage,
) {
  const budget = useReaderBudget(initialUsage);
  const { refresh, block } = budget;
  const [stage, setStage] = useState("");
  const [result, completed] = useState<{ lesson: Lesson; deeper: boolean }>();
  const [error, setError] = useState("");
  const [alert, notify] = useState("");
  const location = useLocation();
  const latest = useRef({ location, open, include });
  latest.current = { location, open, include };
  const active = useRef(false);
  const mounted = useRef(true);
  const recovered = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const observe = useCallback(
    async (promise: Promise<ResearchStatus>, origin?: string, deeper = false) => {
      active.current = true;
      setStage("queued");
      completed(undefined);
      notify("");
      setError("");
      let polling = false;
      try {
        let response = await promise;
        const until = Date.now() + 15 * 60 * 1000;
        while (response.job && mounted.current) {
          if (Date.now() >= until) throw Error("Timed out");
          polling = true;
          const id = response.job;
          remember(id);
          setStage(response.stage ?? "queued");
          await new Promise((r) => window.setTimeout(r, document.hidden ? 8000 : 2200));
          if (!mounted.current) return;
          response = await apiGet<ResearchStatus>("/reader/jobs/" + encodeURIComponent(id));
        }
        if (!mounted.current) return;
        remember();
        if (response.lesson) {
          void refresh();
          const here = latest.current;
          const lesson = response.lesson;
          if (here.location.key === origin) here.open(lesson, deeper);
          else {
            here.include(lesson);
            completed({ lesson, deeper: deeper || !!lesson.dive });
          }
        } else {
          const updated = await refresh();
          if (!mounted.current) return;
          const here = latest.current;
          const message = response.error ?? "No lesson could be confirmed.";
          if (here.location.key === origin) {
            if (!updated || message !== researchBlock(updated)) setError(message);
          } else notify(message);
        }
      } catch {
        const message = polling
          ? "Connection interrupted. Refresh to check your lesson."
          : "Couldn’t confirm the request. Check Trails before trying again.";
        if (mounted.current) notify(message);
      } finally {
        active.current = false;
        if (mounted.current) setStage("");
      }
    },
    [refresh],
  );
  useEffect(() => {
    if (!ready || active.current || recovered.current) return;
    recovered.current = true;
    let id = activeJob;
    try {
      id ??= sessionStorage.getItem(key) ?? undefined;
    } catch {
      /* Optional session hint. */
    }
    if (id && /^[a-f0-9-]{36}$/.test(id)) void observe(apiGet<ResearchStatus>("/reader/jobs/" + id));
  }, [ready, activeJob, observe]);
  async function research(input: Input) {
    if (active.current || block) return;
    const id = crypto.randomUUID();
    const route = "mode" in input ? "morning" : "lessonId" in input ? "deeper" : "research";
    remember(id);
    await observe(apiPost<ResearchStatus>("/reader/" + route, { id, ...input }), location.key, route === "deeper");
  }
  function dismiss() {
    completed(undefined);
    notify("");
  }
  return {
    budget,
    block,
    stage: stages[stage] ?? stage,
    busy: !!stage,
    research,
    error,
    setError,
    alert,
    result,
    dismiss,
  };
}
export const ResearchContext = createContext<ReturnType<typeof useEditionJob> | null>(null);
export function useResearch() {
  const value = useContext(ResearchContext);
  if (!value) throw Error("Research must run inside the reader");
  return value;
}
