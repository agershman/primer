import { useEffect, useRef, useState } from "react";
import type { ExploreInput, Lesson, RunMorningInput } from "../../shared/reading-schemas";
import { apiPost } from "../utils/api";

export function useResearch(open: (lesson: Lesson) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  const sending = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function research(input: Omit<ExploreInput, "id"> | Omit<RunMorningInput, "id">) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const res = await apiPost<{ lesson?: Lesson; error?: string }>(
        "mode" in input ? "/reader/morning" : "/reader/research",
        {
          id: crypto.randomUUID(),
          ...input,
        },
      );
      if (!active.current) return;
      if (res.lesson) open(res.lesson);
      else setError(res.error ?? "No lesson could be confirmed.");
    } catch {
      if (active.current) setError("We couldn’t finish the request. Check Trails or try again later.");
    } finally {
      sending.current = false;
      if (active.current) setBusy(false);
    }
  }
  return { busy, error, setError, research };
}
